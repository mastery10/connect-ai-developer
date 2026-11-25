// Toss Payments widget (SDK v2) with the TEST client key. The amount shown here is only for the widget;
// the server checks the real amount again before it confirms the payment.
(async () => {
  const el = document.getElementById('toss');
  if (!el || typeof TossPayments !== 'function') return;
  const d = el.dataset;
  const widgets = TossPayments(d.clientKey).widgets({customerKey: d.customer});
  await widgets.setAmount({currency: 'KRW', value: Number(d.amount)});
  await widgets.renderPaymentMethods({selector: '#payment-method', variantKey: 'DEFAULT'});
  await widgets.renderAgreement({selector: '#agreement', variantKey: 'AGREEMENT'});
  document.getElementById('pay').addEventListener('click', () => widgets.requestPayment({orderId: d.order, orderName: d.name, successUrl: d.success, failUrl: d.fail}));
})();
