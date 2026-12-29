// Loaded before the landing page draws. Signed-in customers and the installed app go straight to ordering;
// ?about shows the page anyway. The app keeps the flag: see SIGNED_IN in app/app.js.
try {
  if (!new URLSearchParams(location.search).has('about') &&
      (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true ||
       localStorage.getItem('91kitchen:' + new URL('./', location.href).pathname + ':in'))) location.replace('app/');
} catch { /* storage is off: show the page */ }
