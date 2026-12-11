import { ArrowLeft, Check, CreditCard, LockKeyhole, ShieldCheck, X } from 'lucide-react'
import { trackStash } from './lib/analytics'

type CheckoutWallProps = {
  plan: 'plus' | 'premium'
  signedIn: boolean
  email?: string
  onClose: () => void
  onContinue: () => void
}

export default function CheckoutWall({ plan, signedIn, email, onClose, onContinue }: CheckoutWallProps) {
  const premium = plan === 'premium'
  const price = premium ? '$7.99' : '$3.99'
  return <div className="checkout-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <section className="checkout-wall" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
      <header className="checkout-header">
        <button type="button" className="checkout-back" onClick={()=>{trackStash('checkout_closed',{plan});onClose()}} aria-label="Back"><ArrowLeft size={19}/></button>
        <div><span className="checkout-kicker">STASH SECURE CHECKOUT</span><h2 id="checkout-title">Complete your plan</h2></div>
        <button type="button" className="checkout-close" onClick={()=>{trackStash('checkout_closed',{plan});onClose()}} aria-label="Close"><X size={20}/></button>
      </header>
      <div className="checkout-summary">
        <div className="checkout-plan-icon"><CreditCard size={23}/></div>
        <div className="checkout-plan-name"><b>STASH {premium ? 'Premium' : 'Plus'}</b><small>{premium ? '7-day free trial, then monthly' : 'Billed monthly'}</small></div>
        <div className="checkout-price"><strong>{price}</strong><small>/ month</small></div>
      </div>
      <div className="checkout-currency-note">Displayed in USD. Your final charge will be shown in ZAR before payment.</div>
      {premium&&<div className="checkout-trial-note"><Check size={17}/><span><b>7 days free</b><small>Then {price} per month, converted to ZAR at checkout.</small></span></div>}
      <div className="checkout-section-heading"><span>Payment details</span><span className="checkout-secure"><LockKeyhole size={13}/> Secure form</span></div>
      <div className="checkout-field"><label>Cardholder name</label><input disabled placeholder="Name on card"/></div>
      <div className="checkout-field"><label>Card number</label><div className="checkout-input-with-icon"><input disabled placeholder="Secure card entry will appear here"/><CreditCard size={19}/></div></div>
      <div className="checkout-fields-row">
        <div className="checkout-field"><label>Expiry date</label><input disabled placeholder="MM / YY"/></div>
        <div className="checkout-field"><label>Security code</label><input disabled placeholder="CVV"/></div>
      </div>
      <div className="checkout-provider-note"><ShieldCheck size={18}/><p><b>Your card details stay protected.</b><br/>Card fields will be supplied by the payment provider when the gateway is connected. STASH does not collect or store card numbers or security codes.</p></div>
      {email&&<div className="checkout-account-email">Account email <b>{email}</b></div>}
      <button type="button" className="checkout-continue" disabled={signedIn} onClick={()=>{trackStash('checkout_continue_clicked',{plan,signed_in:signedIn});onContinue()}}>{signedIn?'Secure payment integration coming next':'Continue to create account'}</button>
      <p className="checkout-footnote">{signedIn?'This is the checkout preview. No payment is taken and your plan will not change yet.':'You will review your plan again before any payment is processed.'}</p>
    </section>
  </div>
}
