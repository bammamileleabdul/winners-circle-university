export default function TermsPage() {
  return (
    <div className="legalWrap">
      <header className="legalHeader">
        <a href="/" className="legalBack">
          <img src="/emblem.jpg" alt="" className="legalLogo" />
          <span>← Hub</span>
        </a>
      </header>
      <main className="legalMain">
        <h1>Terms &amp; Conditions</h1>
        <p>
          By accessing Winners Circle University (“WCU”), you agree to these Terms. WCU provides educational content
          and a copy-trading service: the WCU Copier places trades from our MT5 account onto your own MT5 account, at a
          broker you choose. Nothing on this site is financial advice.
        </p>

        <h2>Eligibility</h2>
        <ul>
          <li>You must be 18 or older.</li>
          <li>You must be legally allowed to trade forex and CFDs with your broker, and to use a copy-trading service, in your country.</li>
          <li>You are responsible for understanding local rules and tax obligations.</li>
        </ul>

        <h2>The copier and your account</h2>
        <ul>
          <li>Your trading account and funds are held by your broker, under its own terms, not by WCU.</li>
          <li>WCU never asks for, stores or uses your broker passwords, and never holds client money.</li>
          <li>The WCU Copier only places, changes and closes trades that copy our own. You can switch it off at any time.</li>
          <li>Copied trades can differ from ours because of your broker’s prices, spreads, execution and minimum trade sizes, and nothing is copied while your MT5 is closed or disconnected.</li>
        </ul>

        <h2>Fees</h2>
        <ul>
          <li>WCU charges 30% of the new trading profit on your account, worked out every week against a high-water mark.</li>
          <li>Deposits are not counted as profit. No new profit means no fee.</li>
          <li>Statements appear in your members area. If a statement is not paid, copying pauses until it is.</li>
        </ul>

        <h2>Risk</h2>
        <ul>
          <li>Trading forex and CFDs on margin involves high risk and you can lose all of the money you deposit.</li>
          <li>Copying a strategy copies its losses as well as its gains.</li>
          <li>Past performance, including simulator results, does not guarantee future results.</li>
          <li>You remain responsible for your investment decisions.</li>
        </ul>

        <h2>Support</h2>
        <p>
          For questions, contact <a href="mailto:support@winners-circle-university.com">support@winners-circle-university.com</a>.
        </p>

        <p className="legalNote">Last updated: December 11, 2026</p>
      </main>
    </div>
  );
}
