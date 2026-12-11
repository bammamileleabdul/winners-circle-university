export default function SupportPage() {
  return (
    <div className="legalWrap">
      <header className="legalHeader">
        <a href="/" className="legalBack">
          <img src="/emblem.jpg" alt="" className="legalLogo" />
          <span>← Hub</span>
        </a>
      </header>
      <main className="legalMain">
        <h1>Support &amp; FAQ</h1>

        <h2>Contact</h2>
        <p>
          Email: <a href="mailto:support@winners-circle-university.com">support@winners-circle-university.com</a>
        </p>

        <h2>Getting set up</h2>
        <ul>
          <li>Open an MT5 account with any broker that offers gold (XAUUSD), funded with at least $50.</li>
          <li>Create your members account, add the WCU Copier to MT5 on a computer or VPS, and paste in your access code.</li>
          <li>We will never ask for your password. Anyone who does is not us.</li>
        </ul>

        <h2>Fees</h2>
        <ul>
          <li>The fee is 30% of new profit only, worked out at the end of every week.</li>
          <li>No profit means no fee. Your statements appear in your members area.</li>
          <li>Use the fee calculator in the members area to check the maths.</li>
        </ul>

        <h2>Common issues</h2>
        <ul>
          <li>Copier not connecting? Check MT5 is open, Algo Trading is switched on, and our web address is listed under Tools → Options → Expert Advisors → Allow WebRequest for listed URL.</li>
          <li>Nothing copying on your phone? The MT5 phone app can’t run the copier. Use MT5 on a computer or a VPS.</li>
          <li>Deposit or withdrawal questions go to your broker, since they hold your funds.</li>
          <li>Members area login problems: use the same email you signed up with, or contact us.</li>
        </ul>
      </main>
    </div>
  );
}
