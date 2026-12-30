import { Link } from "react-router-dom";
import { Card } from "@components/Card";
import { DAGLIGVAREOVERSIKT } from "../forvaltning/dagligvarer/dagligvareoversiktLenke";
import styles from "./gaver/Gaver.module.css";

/** Innganger fra Hjem & familie. */
export function HjemFamilieScreen() {
  return (
    <div className={styles.side}>
      <Card>
        <Link to="/hjem-familie/gaver" className={styles.lenkekort}>
          <strong className={styles.kortTittel}>Gaver og juleplanlegging →</strong>
          <span className={styles.dempet}>Personer, ideer, budsjett og status for årets jul.</span>
        </Link>
      </Card>
      <Card>
        <Link to={DAGLIGVAREOVERSIKT} className={styles.lenkekort}>
          <strong className={styles.kortTittel}>Dagligvarer →</strong>
          <span className={styles.dempet}>Se hva dagligvarepengene gikk til.</span>
        </Link>
      </Card>
    </div>
  );
}
