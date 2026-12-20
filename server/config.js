// All settings come from the environment. See .env.example.
process.env.TZ = 'Asia/Kolkata'; // cutoffs and delivery days are local to the kitchen
const e = process.env;
const phones = v => (v || '').split(',').map(x => x.replace(/\D/g, '').slice(-10)).filter(x => x.length === 10);

const site = new URL(e.SITE_URL || 'http://localhost');
export const config = {
  // The admin panel has its own address. Admin actions work there and nowhere else.
  adminHost: new URL(e.ADMIN_URL || `${site.protocol}//admin.${site.hostname}`).hostname,
  env: e.NODE_ENV || 'development',
  port: +(e.PORT ?? 8080),
  dataDir: e.DATA_DIR || 'data',
  commit: e.COMMIT || 'local',
  trustProxy: e.TRUST_PROXY === '1',
  secureCookies: (e.SITE_URL || '').startsWith('https://'),
  adminPhones: phones(e.ADMIN_PHONES),
  // log: codes go to the server log, for the operator only. zoho: real SMS through Zoho CPaaS.
  sms: e.SMS_PROVIDER || 'log',
  zoho: {
    url: e.ZOHO_SMS_URL || 'https://cpaas.zoho.in/v1.1/sms', // SMS is offered only in Zoho's India data centre
    token: e.ZOHO_SMS_TOKEN && 'Zoho-enczapikey ' + e.ZOHO_SMS_TOKEN.replace(/^Zoho-enczapikey\s+/i, ''),
    sender: e.ZOHO_SMS_SENDER_KEY, template: e.ZOHO_SMS_TEMPLATE_KEY, otpField: e.ZOHO_SMS_OTP_FIELD || 'otp',
  },
  testCode: e.NODE_ENV === 'test' ? e.TEST_OTP : undefined,
  // simulated: no money moves. razorpay: real payments and refunds.
  payments: e.PAYMENTS || 'simulated',
  razorpay: { id: e.RAZORPAY_KEY_ID, secret: e.RAZORPAY_KEY_SECRET, webhookSecret: e.RAZORPAY_WEBHOOK_SECRET, url: e.NODE_ENV === 'test' && e.RAZORPAY_URL || 'https://api.razorpay.com' },
};

const need = (ok, msg) => { if (!ok) throw new Error(`Configuration: ${msg}`); };
need(config.adminHost !== site.hostname, 'ADMIN_URL must be a different address from SITE_URL');
need(['log', 'zoho'].includes(config.sms), 'SMS_PROVIDER must be log or zoho');
need(['simulated', 'razorpay'].includes(config.payments), 'PAYMENTS must be simulated or razorpay');
if (config.sms === 'zoho') need(config.zoho.token && config.zoho.sender && config.zoho.template, 'zoho needs ZOHO_SMS_TOKEN, ZOHO_SMS_SENDER_KEY and ZOHO_SMS_TEMPLATE_KEY');
if (config.payments === 'razorpay') need(config.razorpay.id && config.razorpay.secret && config.razorpay.webhookSecret, 'razorpay needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET');
