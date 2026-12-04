import { NavLink, Outlet } from "react-router-dom";
import { chain, EXPLORER_URL, OPEN_BOUNTY_ADDRESS } from "../deployment";
import { ConnectButton } from "./ConnectButton";
import { TxBanner } from "./TxBanner";

export function Layout() {
  return (
    <>
      <header className="topbar">
        <div className="container topbar-inner">
          <NavLink to="/" className="brand">
            <span className="brand-mark">◆</span> OpenBounty
          </NavLink>
          <nav className="nav">
            <NavLink to="/" end>
              Explorer
            </NavLink>
            <NavLink to="/create">Créer une prime</NavLink>
            <NavLink to="/me">Mon espace</NavLink>
          </nav>
          <ConnectButton />
        </div>
      </header>

      <TxBanner />

      <main className="container">
        <Outlet />
      </main>

      <footer className="footer container">
        <span>
          {chain.name} · contrat{" "}
          <a
            className="mono link"
            href={`${EXPLORER_URL}/address/${OPEN_BOUNTY_ADDRESS}#code`}
            target="_blank"
            rel="noreferrer"
          >
            {OPEN_BOUNTY_ADDRESS}
          </a>
        </span>
        <span>ETH de test uniquement — aucun argent réel.</span>
      </footer>
    </>
  );
}
