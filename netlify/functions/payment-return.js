/**
 * OceanPayment 同步返回（backUrl）处理器
 * URL: https://ultracheng.com/payment/return
 *
 * 背景：OceanPayment 信用卡 / 3DS 完成后以 POST 把结果送到 backUrl。
 * Netlify 静态首页不处理 POST，直接返回 404（即用户看到的 "Page not found"）。
 * 本函数接收 POST，验签后 303 跳回首页，由 index.html 现有的 URL 参数逻辑展示成功/失败页。
 */

const crypto = require('crypto');

const ACCOUNT     = process.env.OP_ACCOUNT     || '267513';
const TERMINAL    = process.env.OP_TERMINAL    || '26751301';
const SECURE_CODE = process.env.OP_SECURE_CODE || '60L62ZbxnX6NT248pdtfr682r6j0h2N2Td62td64z86x2F4t6vX42DVx404pTBZ4';
const SITE_URL    = process.env.SITE_URL       || 'https://ultracheng.com';

// 同步返回验签结构（嵌入式，官方固定顺序）
const SIGN_FIELDS = [
  'account', 'terminal', 'order_number', 'order_currency', 'order_amount',
  'order_notes', 'card_number', 'payment_id', 'payment_authType',
  'payment_status', 'payment_details', 'payment_risk'
];

// 简单解析 XML 返回体（避免额外依赖）
function xmlToObject(xml) {
  const obj = {};
  const re = /<([A-Za-z0-9_]+)>([^<]*)<\/\1>/g;
  let m;
  while ((m = re.exec(xml || '')) !== null) {
    obj[m[1]] = m[2].trim();
  }
  return obj;
}

function parseBody(event) {
  const body = event.body || '';
  const ct = (event.headers['content-type'] || event.headers['Content-Type'] || '').toLowerCase();
  if (ct.includes('application/json')) {
    try { return JSON.parse(body); } catch (e) { return {}; }
  }
  if (body.trim().startsWith('<')) return xmlToObject(body);
  const out = {};
  new URLSearchParams(body).forEach((v, k) => { out[k] = v; });
  return out;
}

function verifySign(data) {
  if (!data.signValue) return false;
  const raw = SIGN_FIELDS.map(f => data[f] || '').join('') + SECURE_CODE;
  const expected = crypto.createHash('sha256').update(raw, 'utf8').digest('hex').toLowerCase();
  return expected === String(data.signValue).toLowerCase();
}

exports.handler = async (event) => {
  // GET 直接回首页，方便调试时访问该路径
  if (event.httpMethod === 'GET') {
    return { statusCode: 302, headers: { Location: SITE_URL + '/' }, body: '' };
  }

  try {
    const data = parseBody(event);
    const ok = verifySign(data);
    console.log('[OP Return] POST body:', JSON.stringify(data));
    console.log('[OP Return] signValue verified:', ok);

    // 3D 验证场景：网关要求浏览器跳转到 pay_url 完成验证
    if (data.pay_url) {
      return { statusCode: 302, headers: { Location: data.pay_url }, body: '' };
    }

    // 普通场景：带支付结果跳回首页，index.html 的 INIT 代码块负责展示成功/失败页
    const status = String(data.payment_status) === '1' ? '1' : '0';
    const params = new URLSearchParams({
      transaction_status: status,
      order_number: data.order_number || '',
      order_amount: data.order_amount || '',
      failure_reason: status === '0' ? (data.payment_details || data.error_msg || 'Payment was declined') : '',
      payment_solutions: status === '0' ? (data.payment_solutions || '') : ''
    });
    return {
      statusCode: 303,
      headers: { Location: SITE_URL + '/?' + params.toString() },
      body: ''
    };
  } catch (err) {
    console.error('[OP Return] error:', err.message);
    return {
      statusCode: 303,
      headers: { Location: SITE_URL + '/?transaction_status=0' },
      body: ''
    };
  }
};
