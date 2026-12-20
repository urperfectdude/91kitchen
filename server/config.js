// All settings come from the environment. See .env.example.
process.env.TZ = 'Asia/Kolkata'; // cutoffs and delivery days are local to the kitchen
const e = process.env;
const phones = v => (v || '').split(',').map(x => x.replace(/\D/g, '').slice(-10)).filter(x => x.length === 10);

export const config = {
  env: e.NODE_ENV || 'development',
  port: +(e.PORT ?? 8080),
  dataDir: e.DATA_DIR || 'data',
  commit: e.COMMIT || 'local',
  trustProxy: e.TRUST_PROXY === '1',
  secureCookies: (e.SITE_URL || '').startsWith('https://'),
  chefPhones: phones(e.CHEF_PHONES),
  adminPhones: phones(e.ADMIN_PHONES),
  // log: codes go to the server log, for the operator only. msg91: real SMS.
  sms: e.SMS_PROVIDER || 'log',
  msg91: { key: e.MSG91_AUTH_KEY, template: e.MSG91_TEMPLATE_ID },
  testCode: e.NODE_ENV === 'test' ? e.TEST_OTP : undefined,
  // simulated: no money moves. razorpay: real payments and refunds.
  payments: e.PAYMENTS || 'simulated',
  razorpay: { id: e.RAZORPAY_KEY_ID, secret: e.RAZORPAY_KEY_SECRET, webhookSecret: e.RAZORPAY_WEBHOOK_SECRET, url: e.NODE_ENV === 'test' && e.RAZORPAY_URL || 'https://api.razorpay.com' },
};

const need = (ok, msg) => { if (!ok) throw new Error(`Configuration: ${msg}`); };
need(['log', 'msg91'].includes(config.sms), 'SMS_PROVIDER must be log or msg91');
need(['simulated', 'razorpay'].includes(config.payments), 'PAYMENTS must be simulated or razorpay');
if (config.sms === 'msg91') need(config.msg91.key && config.msg91.template, 'msg91 needs MSG91_AUTH_KEY and MSG91_TEMPLATE_ID');
if (config.payments === 'razorpay') need(config.razorpay.id && config.razorpay.secret && config.razorpay.webhookSecret, 'razorpay needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET');
