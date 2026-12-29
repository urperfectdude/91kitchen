// All settings come from the environment. See .env.example.
process.env.TZ = 'Asia/Kolkata'; // cutoffs and delivery days are local to the kitchen
const e = process.env;
const phones = v => (v || '').split(',').map(x => x.replace(/\D/g, '').slice(-10)).filter(x => x.length === 10);

const site = new URL(e.SITE_URL || 'http://localhost');
const chef = e.CHEF_URL ? new URL(e.CHEF_URL) : null;
const cfTest = /_test_/.test(e.CASHFREE_CLIENT_SECRET || '');
export const config = {
  // The admin panel has its own address. Admin actions work there and nowhere else.
  adminHost: new URL(e.ADMIN_URL || `${site.protocol}//admin.${site.hostname}`).hostname,
  // The chef console's own address. Off until CHEF_URL is set: then one sign-in works on the shop and the console.
  chefHost: chef?.hostname, chefUrl: chef?.origin,
  cookieDomain: chef ? site.hostname : undefined,
  env: e.NODE_ENV || 'development',
  port: +(e.PORT ?? 8080),
  dataDir: e.DATA_DIR || 'data',
  commit: e.COMMIT || 'local',
  trustProxy: e.TRUST_PROXY === '1',
  secureCookies: (e.SITE_URL || '').startsWith('https://'),
  adminPhones: phones(e.ADMIN_PHONES),
  // log: codes go to the server log, for the operator only. zoho: real SMS through Zoho CPaaS. twilio: Twilio Verify makes, sends and checks the code.
  sms: e.SMS_PROVIDER || 'log',
  zoho: {
    url: e.ZOHO_SMS_URL || 'https://cpaas.zoho.in/v1.1/sms', // SMS is offered only in Zoho's India data centre
    token: e.ZOHO_SMS_TOKEN && 'Zoho-enczapikey ' + e.ZOHO_SMS_TOKEN.replace(/^Zoho-enczapikey\s+/i, ''),
    sender: e.ZOHO_SMS_SENDER_KEY, template: e.ZOHO_SMS_TEMPLATE_KEY, otpField: e.ZOHO_SMS_OTP_FIELD || 'otp',
  },
  twilio: {
    key: e.TWILIO_API_KEY, secret: e.TWILIO_API_SECRET, service: e.TWILIO_VERIFY_SERVICE_SID,
    // Sending messages needs the account itself: given as TWILIO_ACCOUNT_SID, or the key when the key is the Account SID.
    account: e.TWILIO_ACCOUNT_SID || (/^AC\w{32}$/.test(e.TWILIO_API_KEY || '') ? e.TWILIO_API_KEY : undefined),
    url: e.NODE_ENV === 'test' && e.TWILIO_URL || 'https://verify.twilio.com',
    api: e.NODE_ENV === 'test' && e.TWILIO_API_URL || 'https://api.twilio.com',
    content: e.NODE_ENV === 'test' && e.TWILIO_CONTENT_URL || 'https://content.twilio.com',
  },
  // WhatsApp stays off until the sender (+1…) is set. Templates are sent only once Meta has approved them.
  // TWILIO_WHATSAPP_TEMPLATE, if set, stands in for the first menu template (HX…).
  whatsapp: { from: e.TWILIO_WHATSAPP_FROM, template: e.TWILIO_WHATSAPP_TEMPLATE },
  remindAt: e.REMIND_AT || '19:00', // the evening reminder about the next day's menu, local time
  contactEmail: 'support@stepek.in',
  pushTestHost: e.NODE_ENV === 'test' ? e.PUSH_TEST_HOST : undefined,
  testCode: e.NODE_ENV === 'test' ? e.TEST_OTP : undefined,
  // simulated: no money moves. cashfree: real payments and refunds, or Cashfree's sandbox when the keys are test keys.
  // razorpay: real payments and refunds, or Razorpay's test mode with rzp_test_ keys.
  payments: e.PAYMENTS || 'simulated',
  cashfree: {
    id: e.CASHFREE_CLIENT_ID, secret: e.CASHFREE_CLIENT_SECRET, mode: cfTest ? 'sandbox' : 'production',
    url: e.NODE_ENV === 'test' && e.CASHFREE_URL || `https://${cfTest ? 'sandbox' : 'api'}.cashfree.com/pg`,
  },
  razorpay: {
    id: e.RAZORPAY_KEY_ID, secret: e.RAZORPAY_KEY_SECRET, webhookSecret: e.RAZORPAY_WEBHOOK_SECRET,
    url: e.NODE_ENV === 'test' && e.RAZORPAY_URL || 'https://api.razorpay.com',
  },
  site: site.origin,
};

const need = (ok, msg) => { if (!ok) throw new Error(`Configuration: ${msg}`); };
need(config.adminHost !== site.hostname, 'ADMIN_URL must be a different address from SITE_URL');
if (chef) need(chef.hostname.endsWith('.' + site.hostname) && chef.hostname !== config.adminHost && chef.protocol === site.protocol && site.hostname.includes('.'), 'CHEF_URL must be under SITE_URL, like https://chef.91kitchen.com, and not the admin address. Browsers won’t share a sign-in under plain localhost: use 91kitchen.localhost');
need(['log', 'zoho', 'twilio'].includes(config.sms), 'SMS_PROVIDER must be log, zoho or twilio');
need(['simulated', 'cashfree', 'razorpay'].includes(config.payments), 'PAYMENTS must be simulated, cashfree or razorpay');
need(/^([01]\d|2[0-3]):[0-5]\d$/.test(config.remindAt), 'REMIND_AT must look like 19:00');
if (config.whatsapp.from || config.whatsapp.template) need(/^\+\d{8,15}$/.test(config.whatsapp.from || '') && (!config.whatsapp.template || /^HX\w{32}$/.test(config.whatsapp.template)) && config.twilio.account, 'WhatsApp needs TWILIO_WHATSAPP_FROM (+…) and an Account SID; TWILIO_WHATSAPP_TEMPLATE, if set, is HX…');
if (config.sms === 'zoho') need(config.zoho.token && config.zoho.sender && config.zoho.template, 'zoho needs ZOHO_SMS_TOKEN, ZOHO_SMS_SENDER_KEY and ZOHO_SMS_TEMPLATE_KEY');
if (config.sms === 'twilio') need(config.twilio.key && config.twilio.secret && config.twilio.service, 'twilio needs TWILIO_API_KEY, TWILIO_API_SECRET and TWILIO_VERIFY_SERVICE_SID');
if (config.payments === 'cashfree') need(config.cashfree.id && config.cashfree.secret, 'cashfree needs CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET');
if (config.payments === 'razorpay') {
  need(config.razorpay.id && config.razorpay.secret, 'razorpay needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET');
  need(config.razorpay.webhookSecret || config.razorpay.id.startsWith('rzp_test_'), 'live razorpay keys need RAZORPAY_WEBHOOK_SECRET');
}
