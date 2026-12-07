/**
 * OceanPayment 异步通知（noticeUrl）处理器
 * URL: https://ultracheng.com/payment/notify
 *
 * 要求：接收 XML 推送、验签、记录日志、响应 "receive-ok"。
 */

const crypto = require('crypto');

const ACCOUNT     = process.env.OP_ACCOUNT     || '267513';
const TERMINAL    = process.env.OP_TERMINAL    || '26751301';
const SECURE_CODE = process.env.OP_SECURE_CODE || '60L62ZbxnX6NT248pdtfr682r6j0h2N2Td62td64z86x2F4t6vX42DVx404pTBZ4';

// 官方异步通知验签结构（交易通知）
const SIGN_FIELDS = [
  'account', 'terminal', 'order_number', 'order_currency', 'order_amount',
  'order_notes', 'card_number', 'payment_id', 'payment_authType',
  'payment_status', 'payment_details', 'payment_risk'
];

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
  if (body.trim().startsWith('<')) return xmlToObject(body);
  if (ct.includes('application/json')) {
    try { return JSON.parse(body); } catch (e) { return {}; }
  }
  const out = {};
  new URLSearchParams(body).forEach((v, k) => { out[k] = v; });
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  try {
    const data = parseBody(event);

    console.log('[OP Notify] Received:', JSON.stringify({
      notice_type: data.notice_type,
      order_number: data.order_number,
      order_amount: data.order_amount,
      order_currency: data.order_currency,
      payment_id: data.payment_id,
      payment_status: data.payment_status,
      payment_details: data.payment_details,
      timestamp: new Date().toISOString()
    }));

    const raw = SIGN_FIELDS.map(f => data[f] || '').join('') + SECURE_CODE;
    const expected = crypto.createHash('sha256').update(raw, 'utf8').digest('hex').toLowerCase();
    const received = (data.signValue || '').toLowerCase();
    if (expected === received) {
      console.log('[OP Notify] Signature verified OK');
    } else {
      console.warn('[OP Notify] Signature MISMATCH. expected=' + expected + ' got=' + received);
    }

    console.log('[OP Notify] Order ' + data.order_number + ' status=' + data.payment_status + ' — processing complete');

    // 必须响应 receive-ok，否则网关会重推通知
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: 'receive-ok'
    };
  } catch (err) {
    console.error('[OP Notify] Unexpected error:', err.message);
    // 即使内部出错也回 receive-ok，避免无限重推；错误已记录在日志里
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: 'receive-ok'
    };
  }
};
