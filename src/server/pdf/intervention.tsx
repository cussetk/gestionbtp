/**
 * PDF du rapport d'intervention et des fiches d'intervention fluides (CERFA 15497*04).
 * Construit uniquement à partir de l'instantané figé à la clôture : toujours identique.
 * L'empreinte SHA-256 de l'instantané est imprimée en pied de page.
 */
import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { CerfaSheet, InterventionSnapshot } from "../interventions";

type Photos = Map<string, Buffer>;

function makeStyles(snap: InterventionSnapshot) {
  const f = snap.style.font === "times" ? { regular: "Times-Roman", bold: "Times-Bold" } : { regular: "Helvetica", bold: "Helvetica-Bold" };
  const p = snap.style.primaryColor;
  const ink = snap.style.accentColor;
  return StyleSheet.create({
    page: { fontFamily: f.regular, fontSize: 9, color: ink, paddingTop: 32, paddingBottom: 60, paddingHorizontal: 40, lineHeight: 1.3 },
    band: { position: "absolute", top: 0, left: 0, right: 0, height: 6, backgroundColor: p },
    bold: { fontFamily: f.bold },
    muted: { color: "#5b6773" },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12, gap: 12 },
    company: { maxWidth: 260, textAlign: "right" },
    companyName: { fontFamily: f.bold, fontSize: 12, color: p, marginBottom: 2 },
    title: { fontFamily: f.bold, fontSize: 18, color: p, lineHeight: 1.15 },
    number: { fontFamily: f.bold, fontSize: 11, marginTop: 2 },
    row: { flexDirection: "row", gap: 12, marginBottom: 10 },
    box: { flex: 1, padding: 7, backgroundColor: "#f3f6f8", borderRadius: 3 },
    label: { fontSize: 7.5, color: "#5b6773", marginBottom: 2 },
    h2: { fontFamily: f.bold, fontSize: 10.5, color: p, marginTop: 10, marginBottom: 4 },
    para: { marginBottom: 4 },
    tr: { flexDirection: "row", paddingVertical: 3.5, borderBottomWidth: 0.5, borderBottomColor: "#dfe5ea" },
    photos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    photo: { width: 160, marginBottom: 4 },
    signBox: { marginTop: 10, padding: 8, borderWidth: 0.75, borderColor: "#9aa7b2", borderRadius: 3, width: 260 },
    footer: { position: "absolute", bottom: 20, left: 40, right: 40, fontSize: 6.8, color: "#5b6773", textAlign: "center", borderTopWidth: 0.5, borderTopColor: "#c9d2da", paddingTop: 4 },
    pageNum: { position: "absolute", bottom: 9, right: 40, fontSize: 7, color: "#9aa7b2" },
    // Fiche CERFA
    cerfaHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", borderBottomWidth: 1.2, borderBottomColor: ink, paddingBottom: 6, marginBottom: 8 },
    cerfaTitle: { fontFamily: f.bold, fontSize: 12 },
    cadre: { borderWidth: 0.75, borderColor: "#7d8a96", padding: 6, marginBottom: 6 },
    cadreTitle: { fontFamily: f.bold, fontSize: 8.5, marginBottom: 3 },
    checkRow: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    check: { flexDirection: "row", alignItems: "center", width: "48%", marginBottom: 2 },
    tick: { width: 8, height: 8, borderWidth: 0.75, borderColor: ink, marginRight: 4, alignItems: "center", justifyContent: "center", fontSize: 6.5, fontFamily: f.bold },
    kv: { flexDirection: "row", marginBottom: 1.5 },
    k: { width: 150, color: "#3d4954" },
    v: { flex: 1, fontFamily: f.bold },
  });
}

type S = ReturnType<typeof makeStyles>;

function Footer({ s, snap, sha }: { s: S; snap: InterventionSnapshot; sha: string }) {
  return (
    <>
      <View style={s.footer} fixed>
        {snap.footer.map((l, i) => (
          <Text key={i}>{l}</Text>
        ))}
        <Text>
          Rapport {snap.number} verrouillé le {snap.finished}. Empreinte SHA-256 : {sha}
        </Text>
      </View>
      <Text style={s.pageNum} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </>
  );
}

function Header({ s, snap, title, sub }: { s: S; snap: InterventionSnapshot; title: string; sub: string }) {
  const logo = snap.company.logo;
  return (
    <View style={s.header}>
      <View>
        {logo ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- composant PDF (pas de texte alternatif)
          <Image src={{ data: Buffer.from(logo.data, "base64"), format: logo.format }} style={{ maxWidth: 140, maxHeight: 60, objectFit: "contain", marginBottom: 8 }} />
        ) : null}
        <Text style={s.title}>{title}</Text>
        <Text style={s.number}>{sub}</Text>
      </View>
      <View style={s.company}>
        <Text style={s.companyName}>{snap.company.name}</Text>
        {snap.company.addressLines.map((l, i) => (
          <Text key={i} style={s.muted}>
            {l}
          </Text>
        ))}
        {snap.company.contactLines.map((l, i) => (
          <Text key={`c${i}`} style={s.muted}>
            {l}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Report({ s, snap, sha, photos }: { s: S; snap: InterventionSnapshot; sha: string; photos: Photos }) {
  return (
    <Page size="A4" style={s.page}>
      <View style={s.band} fixed />
      <Header s={s} snap={snap} title="Rapport d'intervention" sub={`N° ${snap.number}`} />
      <View style={s.row}>
        <View style={s.box}>
          <Text style={s.label}>Client</Text>
          <Text style={s.bold}>{snap.client.name}</Text>
          {snap.client.lines.map((l, i) => (
            <Text key={i}>{l}</Text>
          ))}
        </View>
        {snap.site ? (
          <View style={s.box}>
            <Text style={s.label}>Lieu d&apos;intervention</Text>
            <Text style={s.bold}>{snap.site.label}</Text>
            {snap.site.lines.map((l, i) => (
              <Text key={i}>{l}</Text>
            ))}
          </View>
        ) : null}
      </View>
      <View style={s.row}>
        <View style={s.box}>
          <Text style={s.label}>Intervention</Text>
          <Text style={s.bold}>
            {snap.type} : {snap.title}
          </Text>
          {snap.documentNumber ? <Text>Devis / facture : {snap.documentNumber}</Text> : null}
        </View>
        <View style={s.box}>
          <Text style={s.label}>Dates et intervenants</Text>
          {snap.started ? <Text>Début : {snap.started}</Text> : null}
          <Text>Fin : {snap.finished}</Text>
          <Text>Technicien{snap.technicians.length > 1 ? "s" : ""} : {snap.technicians.join(", ") || "—"}</Text>
        </View>
      </View>

      {snap.equipments.length > 0 && (
        <View>
          <Text style={s.h2}>Équipements</Text>
          {snap.equipments.map((e, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <View style={{ flex: 1 }}>
                <Text style={s.bold}>{e.label}</Text>
                <Text style={s.muted}>{[e.location, e.serial && `N° de série ${e.serial}`, e.fluid].filter(Boolean).join(" · ")}</Text>
                {e.note ? <Text>{e.note}</Text> : null}
                {e.leakCheck ? <Text style={s.bold}>{e.leakCheck}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      )}

      <Text style={s.h2}>Travaux réalisés</Text>
      <Text style={s.para}>{snap.report ?? "—"}</Text>
      {snap.recommendations ? (
        <>
          <Text style={s.h2}>Recommandations</Text>
          <Text style={s.para}>{snap.recommendations}</Text>
        </>
      ) : null}
      {snap.cerfa.length > 0 ? (
        <Text style={[s.para, s.muted]}>
          {snap.cerfa.length} fiche{snap.cerfa.length > 1 ? "s" : ""} d&apos;intervention fluides (CERFA 15497*04) jointe{snap.cerfa.length > 1 ? "s" : ""} à ce rapport.
        </Text>
      ) : null}

      {snap.photos.length > 0 && (
        <View>
          <Text style={s.h2}>Photos</Text>
          <View style={s.photos}>
            {snap.photos.map((p) => {
              const data = photos.get(p.id);
              if (!data) return null;
              return (
                <View key={p.id} style={s.photo} wrap={false}>
                  {/* eslint-disable-next-line jsx-a11y/alt-text -- composant PDF */}
                  <Image src={{ data, format: "jpg" }} style={{ width: 160, height: Math.round((160 * p.height) / p.width), objectFit: "cover" }} />
                  {p.caption ? <Text style={[s.muted, { fontSize: 7.5 }]}>{p.caption}</Text> : null}
                </View>
              );
            })}
          </View>
        </View>
      )}

      <View style={s.signBox} wrap={false}>
        <Text style={s.label}>Signature du client</Text>
        {snap.signature ? (
          <>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- composant PDF */}
            <Image src={{ data: Buffer.from(snap.signature.image, "base64"), format: "png" }} style={{ height: 50, objectFit: "contain", alignSelf: "flex-start" }} />
            <Text>
              {snap.signature.name}, le {snap.signature.at}
            </Text>
          </>
        ) : (
          <Text>{snap.clientAbsent ? "Client absent lors de l'intervention." : "—"}</Text>
        )}
      </View>
      <Footer s={s} snap={snap} sha={sha} />
    </Page>
  );
}

function Tick({ s, on, label }: { s: S; on: boolean; label: string }) {
  return (
    <View style={s.check}>
      <View style={s.tick}>
        <Text>{on ? "X" : " "}</Text>
      </View>
      <Text>{label}</Text>
    </View>
  );
}

function KV({ s, k, v }: { s: S; k: string; v: string | null | undefined }) {
  return (
    <View style={s.kv}>
      <Text style={s.k}>{k}</Text>
      <Text style={s.v}>{v || "—"}</Text>
    </View>
  );
}

const NATURES = [
  "Assemblage de l'équipement",
  "Mise en service de l'équipement",
  "Modification de l'équipement",
  "Maintenance de l'équipement",
  "Contrôle d'étanchéité périodique",
  "Contrôle d'étanchéité non périodique",
  "Démantèlement",
  "Autre",
];

function Cerfa({ s, snap, sha, c, index }: { s: S; snap: InterventionSnapshot; sha: string; c: CerfaSheet; index: number }) {
  return (
    <Page size="A4" style={s.page}>
      <View style={s.cerfaHead}>
        <View>
          <Text style={s.cerfaTitle}>Fiche d&apos;intervention</Text>
          <Text>Équipements contenant des fluides frigorigènes</Text>
          <Text style={s.muted}>Contenu conforme au formulaire CERFA n° 15497*04</Text>
        </View>
        <View style={{ textAlign: "right" }}>
          <Text style={s.bold}>
            {snap.number} / {index + 1}
          </Text>
          <Text>Date : {c.date}</Text>
        </View>
      </View>

      <View style={s.row}>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>1. Opérateur</Text>
          <KV s={s} k="Nom" v={c.operator.name} />
          <KV s={s} k="N° SIRET" v={c.operator.siret} />
          <KV s={s} k="N° d'attestation de capacité" v={c.operator.certificate} />
          {c.operator.certificateBody ? <KV s={s} k="Organisme" v={c.operator.certificateBody} /> : null}
          <KV s={s} k="Intervenant" v={c.operator.technician} />
        </View>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>2. Détenteur</Text>
          <KV s={s} k="Nom" v={c.holder.name} />
          <KV s={s} k="Adresse" v={c.holder.address} />
          <KV s={s} k="Identifiant" v={c.holder.identifier} />
        </View>
      </View>

      <View style={s.cadre}>
        <Text style={s.cadreTitle}>3. Équipement concerné</Text>
        <KV s={s} k="Marque et référence" v={c.equipment.brandModel} />
        <KV s={s} k="Repérage / identification" v={c.equipment.reference} />
        <KV s={s} k="Dénomination du fluide" v={c.equipment.refrigerant} />
        <KV s={s} k="Charge totale" v={c.equipment.chargeKg} />
        <KV s={s} k="Tonnage équivalent CO2" v={c.equipment.tco2e ?? (c.equipment.category === "hfo" ? "Sans objet (HFO : seuils en kg)" : "Sans objet")} />
      </View>

      <View style={s.cadre}>
        <Text style={s.cadreTitle}>4. Nature de l&apos;intervention</Text>
        <View style={s.checkRow}>
          {NATURES.map((n) => (
            <Tick key={n} s={s} on={c.natures.includes(n)} label={n === "Autre" && c.natureOther ? `Autre : ${c.natureOther}` : n} />
          ))}
        </View>
      </View>

      <View style={s.row}>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>5. Détecteur manuel de fuite</Text>
          <KV s={s} k="Identification" v={c.detector.id} />
          <KV s={s} k="Contrôlé le" v={c.detector.checkedOn} />
        </View>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>6. à 9. Contrôle d&apos;étanchéité</Text>
          <KV s={s} k="Système permanent de détection" v={c.leakDetection ? "Oui" : "Non"} />
          <KV s={s} k="Périodicité minimale du contrôle" v={c.periodicity} />
        </View>
      </View>

      <View style={s.cadre}>
        <Text style={s.cadreTitle}>10. Fuite(s) constatée(s)</Text>
        <View style={s.checkRow}>
          <Tick s={s} on={!c.leakFound} label="Non" />
          <Tick s={s} on={c.leakFound} label="Oui" />
        </View>
        {c.leakFound ? (
          <>
            <KV s={s} k="Localisation" v={c.leakLocation} />
            <KV s={s} k="Réparation" v={c.leakRepaired ? "Réalisée" : "À faire"} />
          </>
        ) : null}
      </View>

      <View style={s.row}>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>11. Quantité de fluide chargée</Text>
          <KV s={s} k="Total chargé (A + B + C)" v={c.charged.total} />
          <KV s={s} k="A. dont fluide vierge" v={c.charged.virgin} />
          <KV s={s} k="B. dont fluide recyclé" v={c.charged.recycled} />
          <KV s={s} k="C. dont fluide régénéré" v={c.charged.regenerated} />
          {c.charged.newRefrigerant ? <KV s={s} k="Changement de fluide" v={c.charged.newRefrigerant} /> : null}
        </View>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>11. Quantité de fluide récupérée</Text>
          <KV s={s} k="Total récupéré (D + E)" v={c.recovered.total} />
          <KV s={s} k="D. destiné au traitement" v={c.recovered.treatment} />
          <KV s={s} k="N° de bordereau (BSFF)" v={c.recovered.bsff} />
          <KV s={s} k="E. conservé pour réutilisation" v={c.recovered.reuse} />
          <KV s={s} k="Contenant(s)" v={c.containers} />
        </View>
      </View>

      <View style={s.row}>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>12. Code UN et dénomination ADR/RID</Text>
          <Text>{c.wasteUnCode || "—"}</Text>
        </View>
        <View style={[s.cadre, { flex: 1 }]}>
          <Text style={s.cadreTitle}>13. Installation de destination du fluide</Text>
          <Text>{c.wasteDestination || "—"}</Text>
        </View>
      </View>

      <View style={s.cadre}>
        <Text style={s.cadreTitle}>14. Observations</Text>
        <Text>{c.observations || "—"}</Text>
      </View>

      <View style={s.row}>
        <View style={[s.cadre, { flex: 1, minHeight: 60 }]}>
          <Text style={s.cadreTitle}>Opérateur</Text>
          <Text>
            {c.operator.technician}, le {c.date}
          </Text>
          <Text style={s.muted}>Validé dans l&apos;application (rapport verrouillé {snap.number}).</Text>
        </View>
        <View style={[s.cadre, { flex: 1, minHeight: 60 }]}>
          <Text style={s.cadreTitle}>Détenteur</Text>
          {snap.signature ? (
            <>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- composant PDF */}
              <Image src={{ data: Buffer.from(snap.signature.image, "base64"), format: "png" }} style={{ height: 36, objectFit: "contain", alignSelf: "flex-start" }} />
              <Text>
                {snap.signature.name}, le {snap.signature.at}
              </Text>
            </>
          ) : (
            <Text>{snap.clientAbsent ? "Détenteur absent : fiche à lui transmettre." : "—"}</Text>
          )}
        </View>
      </View>
      <Footer s={s} snap={snap} sha={sha} />
    </Page>
  );
}

export async function renderInterventionPdf(snap: InterventionSnapshot, sha: string, photos: Photos, opts: { cerfaOnly?: boolean } = {}): Promise<Buffer> {
  const s = makeStyles(snap);
  return renderToBuffer(
    <Document title={`${opts.cerfaOnly ? "Fiches fluides" : "Rapport d'intervention"} ${snap.number}`} author={snap.company.name} language="fr">
      {opts.cerfaOnly ? null : <Report s={s} snap={snap} sha={sha} photos={photos} />}
      {snap.cerfa.map((c, i) => (
        <Cerfa key={i} s={s} snap={snap} sha={sha} c={c} index={i} />
      ))}
    </Document>,
  );
}
