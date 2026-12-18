/** Keep the visible address, clipboard link and QR on the same LAN interface. */
export function createInvite(notify: (text: string) => void) {
  const qr = document.querySelector<HTMLImageElement>("#qrCode")!;
  const label = document.getElementById("urlFallback")!;
  const copy = document.querySelector<HTMLButtonElement>("#copyLink")!;
  const network = document.querySelector<HTMLSelectElement>("#network")!;
  let invite = "";
  let room = "";
  let request = 0;
  function show() {
    const base = network.value;
    invite = base + "/controller?room=" + encodeURIComponent(room);
    label.replaceChildren(new URL(base).host, document.createElement("wbr"), "/controller");
    copy.disabled = false;
    qr.src = "/api/qr?data=" + encodeURIComponent(invite);
  }
  qr.onload = () => qr.classList.remove("hidden");
  qr.onerror = () => {
    qr.classList.add("hidden");
    notify("QR unavailable. Open the address on your phone and enter the room code.");
  };
  network.onchange = show;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(invite);
      notify("Invite link copied");
    } catch {
      window.prompt("Copy this invite link", invite);
    }
  };
  return async (roomId: string) => {
    const version = ++request;
    room = roomId;
    copy.disabled = true;
    qr.classList.add("hidden");
    label.textContent = "Finding your network…";
    try {
      const response = await fetch("/api/lan-urls");
      const { urls } = await response.json() as { urls: string[] };
      if (version !== request) return;
      const previous = network.value;
      network.replaceChildren(...urls.map(url => new Option(new URL(url).host, url)));
      document.getElementById("networkRow")!.classList.toggle("hidden", urls.length < 2);
      if (urls.includes(previous)) network.value = previous;
      else if (urls.includes(location.origin)) network.value = location.origin;
      if (urls.length) show();
      else label.textContent = "Connect to Wi-Fi, then reload.";
    } catch {
      if (version === request) label.textContent = "Network unavailable. Reload to retry.";
    }
  };
}
