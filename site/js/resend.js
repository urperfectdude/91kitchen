// "Resend code" button. The server allows one code every 30 seconds, so the button counts down first.
export function resend(button, send) {
  const wait = () => {
    const until = Date.now() + 30e3;
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      button.disabled = left > 0;
      button.textContent = left > 0 ? `Resend code in ${left}s` : 'Resend code';
      if (left <= 0 || !button.isConnected) clearInterval(timer);
    };
    const timer = setInterval(tick, 500);
    tick();
  };
  button.onclick = async () => {
    button.disabled = true;
    if (await send()) wait(); else button.disabled = false;
  };
  wait();
}
