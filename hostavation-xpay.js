(function(w){
  'use strict';
  if(w.HostavationXPay)return;
  async function start(flow, targetId){
    if(!['saas','homes'].includes(flow))throw new Error('Unsupported checkout type.');
    if(!targetId)throw new Error('Missing payment or booking reference.');
    if(!w.StayFlowSupabase||!w.StayFlowSupabase.functions)throw new Error('Payment service is not ready. Refresh and try again.');
    var payload={flow:flow,idempotency_key:w.crypto.randomUUID()};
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
    var method=await db.from('payment_methods').select('id')
      .eq('method_code','xpay_card').eq('is_active',true).eq('is_customer_visible',true).single();
    if(method.error||!method.data)throw new Error('Online payment is not currently available.');
    var created=await db.rpc('sf_billing_create_subscription_checkout',{
      p_billing_account_id:input.billing_account_id,
      p_plan_id:input.plan_id,
      p_billing_cycle:input.billing_cycle,
      p_payment_method_id:method.data.id,
      p_idempotency_key:w.crypto.randomUUID()
    });
    if(created.error)throw new Error(created.error.message||'Could not create subscription invoice.');
    var paymentId=created.data&&created.data.payment_id;
    if(!paymentId)throw new Error('Subscription checkout did not return a payment reference.');
    return start('saas',paymentId);
  }
  async function createHomesBookingAndPay(input){
    input=input||{};
    var db=w.StayFlowSupabase;
    if(!db)throw new Error('Payment service is not ready.');
    var created=await db.rpc('hv_create_homes_booking_v2',{
      p_listing_id:input.listing_id,
      p_check_in:input.check_in,
      p_check_out:input.check_out,
      p_guest_count:input.guest_count,
      p_idempotency_key:w.crypto.randomUUID()
    });
    if(created.error)throw new Error(created.error.message||'Could not create Homes booking.');
    var bookingId=created.data;
    if(!bookingId)throw new Error('Homes booking did not return a booking reference.');
    return start('homes',bookingId);
  }
  w.HostavationXPay={
    startSaas:function(paymentId){return start('saas',paymentId);},
    startSaasSubscription:startSaasSubscription,
    startHomes:function(bookingId){return start('homes',bookingId);},
    createHomesBookingAndPay:createHomesBookingAndPay
  };
})(window);
