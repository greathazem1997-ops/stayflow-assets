(function(w){
  'use strict';
  if(w.HostavationXPay)return;
  function idempotencyKey(flow,targetId){
    var keyName='hv_xpay_idem_'+flow+'_'+targetId;
    try{var existing=w.sessionStorage.getItem(keyName);if(existing&&/^[0-9a-f-]{36}$/i.test(existing))return existing;var created=w.crypto.randomUUID();w.sessionStorage.setItem(keyName,created);return created;}
    catch(e){return w.crypto.randomUUID();}
  }
  async function start(flow, targetId){
    if(!['saas','homes'].includes(flow))throw new Error('Unsupported checkout type.');
    if(!targetId)throw new Error('Missing payment or booking reference.');
    if(!w.StayFlowSupabase||!w.StayFlowSupabase.functions)throw new Error('Payment service is not ready. Refresh and try again.');
    var payload={flow:flow,idempotency_key:idempotencyKey(flow,targetId)};
    if(flow==='saas')payload.payment_id=targetId;else payload.booking_id=targetId;
    var result=await w.StayFlowSupabase.functions.invoke('xpay-create-checkout',{body:payload});
    if(result.error)throw new Error(result.error.message||'Could not start online payment.');
    var data=result.data||{};
    if(!data.checkout_url||!/^https:\/\/checkout\.xpay\.app\//.test(data.checkout_url)){
      throw new Error(data.error||'XPay did not return a valid hosted checkout URL.');
    }
    w.location.assign(data.checkout_url);
    return data;
  }
  async function startSaasSubscription(input){
    input=input||{};
    var db=w.StayFlowSupabase;
    if(!db)throw new Error('Payment service is not ready.');
    var count=Number(input.unit_count);
    if(!Number.isInteger(count)||count<1||count>20)throw new Error('Choose a property capacity between 1 and 20.');
    if(!input.billing_account_id||!input.plan_id||!['monthly','semiannual','annual'].includes(input.billing_cycle))throw new Error('Complete the subscription selections first.');
    var method=await db.from('payment_methods').select('id')
      .eq('method_code','xpay_card').eq('provider','xpay')
      .eq('is_active',true).eq('is_customer_visible',true).maybeSingle();
    if(method.error)throw method.error;
    if(!method.data)throw new Error('Online card payment is not enabled yet. Test Mode setup is still required.');
    var created=await db.rpc('sf_billing_create_personal_subscription_checkout',{
      p_billing_account_id:input.billing_account_id,
      p_plan_id:input.plan_id,
      p_billing_cycle:input.billing_cycle,
      p_payment_method_id:method.data.id,
      p_idempotency_key:input.idempotency_key||idempotencyKey('saas-subscription',input.billing_account_id),
      p_requested_unit_count:count
    });
    if(created.error)throw new Error(created.error.message||'Could not create subscription invoice.');
    var paymentId=created.data&&created.data.payment_id;
    if(!paymentId)throw new Error('Subscription checkout did not return a payment reference.');
    return start('saas',paymentId);
  }
  w.HostavationXPay={
    startSaas:function(paymentId){return start('saas',paymentId);},
    startSaasSubscription:startSaasSubscription,
    startHomes:function(bookingId){return start('homes',bookingId);}
  };
})(window);
