/**
 * Registre unique du personnel (art. L1221-13 du code du travail) : salariés dans l'ordre
 * des embauches, avec les mentions de la fiche RH. Page paysage, une ligne par salarié.
 */
import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { contractLabel } from "@/lib/hr";
import { formatIsoDate } from "@/lib/dates";
import type { personnelRegister } from "../hr";

type Data = Awaited<ReturnType<typeof personnelRegister>>;

const s = StyleSheet.create({
  page: { fontFamily: "Helvetica", fontSize: 8, color: "#13202b", padding: 28, paddingBottom: 44 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 15, marginBottom: 2 },
  sub: { fontSize: 8.5, color: "#5b6773", marginBottom: 12 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#c9d2da", paddingVertical: 4 },
  head: { flexDirection: "row", backgroundColor: "#eef3f6", paddingVertical: 5, fontFamily: "Helvetica-Bold" },
  footer: { position: "absolute", bottom: 18, left: 28, right: 28, fontSize: 7, color: "#5b6773", textAlign: "center" },
});

const COLS: [string, number][] = [
  ["Nom et prénom", 15],
  ["Nationalité", 9],
  ["Naissance", 8],
  ["Sexe", 4],
  ["Emploi", 13],
  ["Qualification", 10],
  ["Contrat", 10],
  ["Entrée", 8],
  ["Sortie", 8],
  ["Titre de travail (étranger)", 15],
];

function cell(v: string, w: number, i: number) {
  return (
    <Text key={i} style={{ width: `${w}%`, paddingHorizontal: 3 }}>
      {v}
    </Text>
  );
}

function RegisterPdf({ d }: { d: Data }) {
  const date = (v: string | null | undefined) => (v ? formatIsoDate(v, "medium") : "");
  return (
    <Document title="Registre unique du personnel">
      <Page size="A4" orientation="landscape" style={s.page}>
        <Text style={s.title}>Registre unique du personnel</Text>
        <Text style={s.sub}>
          {d.org?.name ?? ""}
          {d.org?.siret ? ` · SIRET ${d.org.siret}` : ""} · édité le {formatIsoDate(d.today, "long")}
        </Text>
        <View style={s.head} fixed>
          {COLS.map(([l, w], i) => cell(l, w, i))}
        </View>
        {d.rows.length === 0 && <Text style={{ marginTop: 10 }}>Aucun salarié enregistré.</Text>}
        {d.rows.map((r, n) => {
          const p = r.profile;
          const permit = r.permit ? [r.permit.label ?? "Titre de séjour", r.permit.number ? `n° ${r.permit.number}` : ""].filter(Boolean).join(" ") : "";
          const values = [r.name, p?.nationality ?? "", date(p?.birthDate), p?.sex ?? "", p?.position ?? "", p?.qualification ?? "", p?.contractType ? contractLabel(p.contractType) : "", date(p?.hiredOn), date(p?.leftOn), permit];
          return (
            <View key={n} style={s.row} wrap={false}>
              {values.map((v, i) => cell(v, COLS[i][1], i))}
            </View>
          );
        })}
        <Text style={s.footer} render={({ pageNumber, totalPages }) => `Registre tenu dans ClimTerrain · page ${pageNumber} / ${totalPages}`} fixed />
      </Page>
    </Document>
  );
}

export async function renderRegisterPdf(d: Data): Promise<Buffer> {
  return renderToBuffer(<RegisterPdf d={d} />);
}
