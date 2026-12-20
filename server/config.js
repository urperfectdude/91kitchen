// All settings come from the environment. See .env.example.
process.env.TZ = 'Asia/Kolkata'; // cutoffs and delivery days are local to the kitchen
const e = process.env;
const phones = v => (v || '').split(',').map(x => x.replace(/\D/g, '').slice(-10)).filter(x => x.length === 10);

const site = new URL(e.SITE_URL || 'http://localhost');
const cfTest = /_test_/.test(e.CASHFREE_CLIENT_SECRET || '');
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
  // log: codes go to the server log, for the operator only. zoho: real SMS through Zoho CPaaS. twilio: Twilio Verify makes, sends and checks the code.
  sms: e.SMS_PROVIDER || 'log',
  zoho: {
    url: e.ZOHO_SMS_URL || 'https://cpaas.zoho.in/v1.1/sms', // SMS is offered only in Zoho's India data centre
    token: e.ZOHO_SMS_TOKEN && 'Zoho-enczapikey ' + e.ZOHO_SMS_TOKEN.replace(/^Zoho-enczapikey\s+/i, ''),
    sender: e.ZOHO_SMS_SENDER_KEY, template: e.ZOHO_SMS_TEMPLATE_KEY, otpField: e.ZOHO_SMS_OTP_FIELD || 'otp',
  },
  twilio: {
    key: e.TWILIO_API_KEY, secret: e.TWILIO_API_SECRET, service: e.TWILIO_VERIFY_SERVICE_SID,
    url: e.NODE_ENV === 'test' && e.TWILIO_URL || 'https://verify.twilio.com',
  },
  testCode: e.NODE_ENV === 'test' ? e.TEST_OTP : undefined,
  // simulated: no money moves. cashfree: real payments and refunds, or Cashfree's sandbox when the keys are test keys.
  payments: e.PAYMENTS || 'simulated',
  cashfree: {
    id: e.CASHFREE_CLIENT_ID, secret: e.CASHFREE_CLIENT_SECRET, mode: cfTest ? 'sandbox' : 'production',
    url: e.NODE_ENV === 'test' && e.CASHFREE_URL || `https://${cfTest ? 'sandbox' : 'api'}.cashfree.com/pg`,
  },
  site: site.origin,
};

const need = (ok, msg) => { if (!ok) throw new Error(`Configuration: ${msg}`); };
need(config.adminHost !== site.hostname, 'ADMIN_URL must be a different address from SITE_URL');
need(['log', 'zoho', 'twilio'].includes(config.sms), 'SMS_PROVIDER must be log, zoho or twilio');
need(['simulated', 'cashfree'].includes(config.payments), 'PAYMENTS must be simulated or cashfree');
if (config.sms === 'zoho') need(config.zoho.token && config.zoho.sender && config.zoho.template, 'zoho needs ZOHO_SMS_TOKEN, ZOHO_SMS_SENDER_KEY and ZOHO_SMS_TEMPLATE_KEY');
if (config.sms === 'twilio') need(config.twilio.key && config.twilio.secret && config.twilio.service, 'twilio needs TWILIO_API_KEY, TWILIO_API_SECRET and TWILIO_VERIFY_SERVICE_SID');
if (config.payments === 'cashfree') need(config.cashfree.id && config.cashfree.secret, 'cashfree needs CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET');
