// PortOne V2 browser SDK with a TEST channel. The amount here is only for the payment window;
// the server asks PortOne's API about the payment and checks the amount before anything is marked paid.
(() => {
  const el = document.getElementById('portone');
  const btn = document.getElementById('pay');
  const err = document.getElementById('portone-error');
  if (!el || !btn || typeof PortOne === 'undefined') return;
  const d = el.dataset;
  const say = (t) => { if (err) { err.textContent = t; err.hidden = false; } btn.disabled = false; };
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      // on a phone PortOne usually goes to redirectUrl itself (with paymentId, code, message); on a computer it answers here
      const r = await PortOne.requestPayment({storeId: d.store, channelKey: d.channel, paymentId: d.payment, orderName: d.name, totalAmount: Number(d.amount), currency: 'CURRENCY_KRW', payMethod: 'CARD', redirectUrl: d.redirect});
      if (r && r.code !== undefined) return say('결제가 끝나지 않았어요: ' + (r.message || r.code));
      location.href = d.redirect + '&paymentId=' + encodeURIComponent(d.payment);
    } catch (e) { say('결제 창을 열지 못했어요. 다시 시도해 주세요.'); }
  });
})();
