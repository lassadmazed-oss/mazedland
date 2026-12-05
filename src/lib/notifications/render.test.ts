import { describe, it, expect } from "vitest";
import { createTranslator } from "next-intl";
import fr from "../../../messages/fr.json";
import ar from "../../../messages/ar.json";
import { renderNotification } from "./render";

const tr = (locale: "fr" | "ar") =>
  createTranslator({ locale, messages: locale === "fr" ? fr : ar, namespace: "notifications" });

const expiring = {
  kind: "listing_expiring",
  title: "Votre annonce expire bientôt",
  body: "stored body",
  payload: { vars: { title: "Villa · Sidi Mansour", expires_at: "2026-10-09T22:30:00+00:00" } },
};

describe("renderNotification", () => {
  it("renders the French template, dated in Tunisian time", () => {
    // 22:30 UTC on the 9th is 23:30 in Tunis — still the 9th, not the 10th.
    expect(renderNotification(expiring, tr("fr"), "fr")).toEqual({
      title: "Votre annonce expire bientôt",
      body: "« Villa · Sidi Mansour » reste en ligne jusqu'au 09/10. Vous pourrez la renouveler dès ce jour-là.",
    });
  });

  it("renders the same row in Arabic for an Arabic reader", () => {
    const out = renderNotification(expiring, tr("ar"), "ar");
    expect(out.title).toBe("إعلانك قريب يوفى");
    expect(out.body).toContain("« Villa · Sidi Mansour »");
    expect(out.body).toContain("09");
  });

  // 0235: past the day's alerts, a demande's notice is updated with a count.
  it("says how many annonces a demande got today", () => {
    const n = {
      kind: "request_match",
      title: "Nouvelles annonces pour votre demande",
      body: "stored",
      payload: { request_id: "r", repeats: 7, vars: { variant: "many", count: 7, title: "Villa S+4 · Sfax" } },
    };
    expect(renderNotification(n, tr("fr"), "fr")).toEqual({
      title: "7 nouvelles annonces pour votre demande aujourd'hui",
      body: "La dernière : « Villa S+4 · Sfax ». Retrouvez-les toutes dans vos demandes.",
    });
    const ar7 = renderNotification(n, tr("ar"), "ar");
    expect(ar7.title).toBe("7 إعلانات جداد يناسبو طلبك اليوم");
    expect(ar7.body).toContain("«Villa S+4 · Sfax»");
    // The single alert keeps its own wording.
    const one = { ...n, payload: { request_id: "r", vars: { title: "Villa" } } };
    expect(renderNotification(one, tr("fr"), "fr").title).toBe("Un bien correspond à votre demande");
  });

  it("formats amounts and names the payment kind", () => {
    const n = {
      kind: "admin_receipt_pending",
      title: "x",
      body: "x",
      payload: { vars: { amount: 15, paymentKind: "listing_fee" } },
    };
    expect(renderNotification(n, tr("fr"), "fr").body).toBe("Un reçu de frais d'annonce (15 TND) attend votre validation.");
    expect(renderNotification(n, tr("ar"), "ar").body).toBe("وصل معلوم نشر إعلان (15 د.ت) في انتظار المصادقة.");
    const sub = { ...n, payload: { vars: { amount: 59, paymentKind: "subscription" } } };
    expect(renderNotification(sub, tr("fr"), "fr").body).toBe("Un reçu d'abonnement (59 TND) attend votre validation.");
  });

  it("says the currency and what was paid for when a payment is accepted", () => {
    // « Votre paiement de 59 pour abonnement » : no unit, no article.
    const plain = { kind: "payment_accepted", title: "x", body: "x", payload: { vars: { variant: "plain", amount: 59, paymentKind: "subscription" } } };
    expect(renderNotification(plain, tr("fr"), "fr").body).toBe("Votre paiement de 59 TND pour votre abonnement est validé.");
    expect(renderNotification(plain, tr("ar"), "ar").body).toBe("خلاصك متاع 59 د.ت على الاشتراك تقبل.");
    const invoice = { ...plain, payload: { vars: { variant: "invoice", amount: 1200, paymentKind: "listing_fee", number: "F-2026-0012" } } };
    expect(renderNotification(invoice, tr("fr"), "fr")).toEqual({
      title: "Paiement validé — facture F-2026-0012",
      body: "Votre paiement de 1 200 TND pour vos frais d'annonce est validé. Votre facture F-2026-0012 est prête : ouvrez-la pour l'imprimer.",
    });
  });

  it("shows a broadcast in the language the admin typed it in for the reader", () => {
    const broadcast = {
      kind: "maintenance",
      title: "Maintenance ce soir",
      body: "Le site sera indisponible de 23h à minuit.",
      payload: { scheduled_at: "2026-11-02T22:00:00.000Z", i18n: { ar: { title: "صيانة الليلة", body: "السيت ما يخدمش من 23 لنص الليل." } } },
    };
    expect(renderNotification(broadcast, tr("fr"), "fr")).toEqual({ title: broadcast.title, body: broadcast.body });
    expect(renderNotification(broadcast, tr("ar"), "ar")).toEqual({ title: "صيانة الليلة", body: "السيت ما يخدمش من 23 لنص الليل." });
    // Only the title typed in Arabic: the body stays the French one.
    const titleOnly = { ...broadcast, payload: { i18n: { ar: { title: "صيانة الليلة", body: " " } } } };
    expect(renderNotification(titleOnly, tr("ar"), "ar")).toEqual({ title: "صيانة الليلة", body: broadcast.body });
  });

  it("tells the admins about the QA tour, in their language, with real plurals", () => {
    const found = { kind: "qa_report", title: "x", body: "x", payload: { vars: { variant: "found", found: 12, critical: 2 } } };
    expect(renderNotification(found, tr("fr"), "fr")).toEqual({
      title: "Tour de contrôle du site",
      body: "12 problèmes trouvés (2 critiques). Les corrections sont en cours : vous serez prévenu quand elles seront en ligne.",
    });
    expect(renderNotification(found, tr("ar"), "ar").body).toContain("لقينا 12 مشكل");
    const fixed = { kind: "qa_report", title: "x", body: "x", payload: { vars: { variant: "fixed", fixed: 1, left: 0 } } };
    expect(renderNotification(fixed, tr("fr"), "fr").body).toBe("1 problème corrigé et publié. Rien ne reste à traiter.");
    expect(renderNotification(fixed, tr("ar"), "ar").body).toBe("تصلّح مشكل واحد وتنشر. ما بقى حتى شي.");
  });

  it("uses real plurals", () => {
    const n = (count: number) => ({ kind: "credits_expired", title: "x", body: "x", payload: { vars: { count } } });
    expect(renderNotification(n(1), tr("fr"), "fr").body).toBe("Votre publication restante a expiré.");
    expect(renderNotification(n(3), tr("fr"), "fr").body).toBe("Vos 3 publications restantes ont expiré.");
    expect(renderNotification(n(3), tr("ar"), "ar").body).toBe("انتهت صلاحية 3 عمليات نشر متبقية.");
    expect(renderNotification(n(2), tr("ar"), "ar").body).toBe("انتهت صلاحية عمليتي النشر المتبقيتين.");
  });

  it("picks the variant's wording", () => {
    const n = {
      kind: "listing_payment_received",
      title: "x",
      body: "x",
      payload: { vars: { title: "Terrain", variant: "captured" } },
    };
    expect(renderNotification(n, tr("fr"), "fr").title).toBe("Paiement validé");
  });

  it("renders the kinds the API routes produce", () => {
    const credit = {
      kind: "listing_submitted",
      title: "x",
      body: "x",
      payload: { vars: { title: "Villa", variant: "credit", remaining: 4 } },
    };
    expect(renderNotification(credit, tr("fr"), "fr").body).toBe(
      "« Villa » est en cours de vérification. Il vous reste 4 publications.",
    );
    expect(renderNotification(credit, tr("ar"), "ar").body).toBe("« Villa » قيد المراجعة. بقاتلك 4 عمليات نشر.");

    const published = {
      kind: "listing_published",
      title: "x",
      body: "x",
      payload: { vars: { title: "Villa", expires_at: "2026-11-05T09:00:00.000Z" } },
    };
    expect(renderNotification(published, tr("fr"), "fr").body).toBe("« Villa » est visible jusqu'au 05/11/2026.");

    const badge = { kind: "badge_granted", title: "x", body: "x", payload: { vars: {} } };
    expect(renderNotification(badge, tr("ar"), "ar").title).toBe("شارة البائع الموثّق");

    const pack = { kind: "pack_purchased", title: "x", body: "x", payload: { vars: { quota: 1 } } };
    expect(renderNotification(pack, tr("fr"), "fr").body).toBe("1 publication ajoutée à votre compte.");
  });

  it("keeps the stored text for old rows and kinds without a template", () => {
    const old = { kind: "listing_expired", title: "Annonce expirée", body: "« A » n'est plus visible.", payload: {} };
    expect(renderNotification(old, tr("ar"), "ar")).toEqual({ title: old.title, body: old.body });
    const broadcast = { kind: "announcement", title: "Maintenance ce soir", body: "…", payload: { vars: { x: 1 } } };
    expect(renderNotification(broadcast, tr("ar"), "ar")).toEqual({ title: broadcast.title, body: broadcast.body });
  });

  it("says a visit's day and half-day in the reader's words (0174)", () => {
    const n = {
      kind: "visit_confirmed",
      title: "x",
      body: "x",
      payload: { vars: { title: "S+2 La Marsa", visit_day: "2026-10-28", visit_part: "morning", note: "", variant: "plain" } },
    };
    expect(renderNotification(n, tr("fr"), "fr").body).toBe("Votre visite de « S+2 La Marsa » est confirmée : mercredi 28 octobre · le matin.");
    expect(renderNotification(n, tr("ar"), "ar").body).toContain("الصباح");
  });

  it("says a proposed moment, with or without the seller's word, and its acceptance (0231)", () => {
    const base = { title: "x", body: "x" };
    const plain = { ...base, kind: "visit_proposed", payload: { vars: { title: "S+2 La Marsa", visit_day: "2026-11-27", visit_part: "afternoon", note: "", variant: "plain" } } };
    const withNote = { ...plain, payload: { vars: { ...plain.payload.vars, note: "Je voyage jusqu'à jeudi", variant: "with_note" } } };
    const fr = renderNotification(plain, tr("fr"), "fr").body;
    expect(fr).toContain("S+2 La Marsa");
    expect(fr).toContain("vendredi 27 novembre");
    expect(fr).not.toContain("Je voyage");
    expect(renderNotification(withNote, tr("fr"), "fr").body).toContain("Je voyage jusqu'à jeudi");
    expect(renderNotification(plain, tr("ar"), "ar").body).toContain("S+2 La Marsa");
    const accepted = { ...base, kind: "visit_accepted", payload: { vars: { title: "S+2 La Marsa", name: "Karim", visit_day: "2026-11-27", visit_part: "afternoon" } } };
    const acc = renderNotification(accepted, tr("fr"), "fr").body;
    expect(acc).toContain("Karim");
    expect(acc).toContain("vendredi 27 novembre");
  });

  it("says the three figures of a price offer (0211) in the reader's language", () => {
    const received = {
      kind: "offer_received",
      title: "x",
      body: "x",
      payload: { vars: { title: "S+3 Sfax", name: "Amel", amount: 198000, asking: 220000 } },
    };
    const fr1 = renderNotification(received, tr("fr"), "fr");
    expect(fr1.title).toMatch(/^Nouvelle offre : 198\s000 TND$/);
    expect(fr1.body).toMatch(/Amel propose 198\s000 TND pour « S\+3 Sfax » \(prix affiché 220\s000 TND\)/);
    const countered = {
      kind: "offer_countered",
      title: "x",
      body: "x",
      payload: { vars: { title: "S+3 Sfax", amount: 198000, counter: 215000, note: "", variant: "plain" } },
    };
    const ar1 = renderNotification(countered, tr("ar"), "ar");
    expect(ar1.title).toContain("البائع يقترح");
    expect(ar1.body).toContain("« S+3 Sfax »");
    expect(ar1.body).not.toContain("{counter}");
    const expired = { kind: "offer_expired", title: "x", body: "x", payload: { vars: { title: "S+3 Sfax", amount: 215000, variant: "countered" } } };
    expect(renderNotification(expired, tr("fr"), "fr").body).toMatch(/votre prix de 215\s000 TND pour « S\+3 Sfax »/);
  });

  it("tells the admins in both languages when WinSMS stops delivering and when it is back", () => {
    const down = { kind: "admin_sms_down", title: "x", body: "x", payload: { vars: { reason: "Connection refused", at: "12:51" } } };
    expect(renderNotification(down, tr("fr"), "fr").body).toBe(
      "Depuis 12:51 (heure de Tunis), les SMS ne partent plus (WinSMS : « Connection refused »). Ils sont mis en attente et renvoyés dès que le fournisseur répond.",
    );
    const ad = renderNotification(down, tr("ar"), "ar");
    expect(ad.body).toContain("12:51");
    expect(ad.body).toContain("Connection refused");
    expect(ad.body).not.toContain("{");
    const up = { kind: "admin_sms_up", title: "x", body: "x", payload: { vars: { count: 3 } } };
    expect(renderNotification(up, tr("fr"), "fr").body).toBe("WinSMS répond de nouveau. 3 SMS renvoyé(s).");
    expect(renderNotification(up, tr("ar"), "ar").body).toContain("3");
  });

  it("words the evening report of Prospection around the members' lines, in both languages", () => {
    const report = {
      kind: "admin_prospect_report",
      title: "x",
      body: "x",
      payload: { vars: { day: "14/11", lines: "Smartimmo 12 · 3 · 1 | Sami 0 · 0 · 0" } },
    };
    const f = renderNotification(report, tr("fr"), "fr");
    expect(f.title).toBe("Prospection : le bilan du jour");
    expect(f.body).toBe("14/11 — premiers messages · oui · en ligne : Smartimmo 12 · 3 · 1 | Sami 0 · 0 · 0");
    const a = renderNotification(report, tr("ar"), "ar");
    expect(a.title).toBe("الاستقطاب: حصيلة النهار");
    expect(a.body).toContain("Smartimmo 12 · 3 · 1 | Sami 0 · 0 · 0");
    expect(a.body).not.toContain("{lines}");
  });

  it("adds the agencies' part to the evening report when there is one", () => {
    const report = {
      kind: "admin_prospect_report",
      title: "x",
      body: "x",
      payload: { vars: { variant: "withAgencies", day: "18/11", lines: "Amine 4 · 3 · 1", agencies: "Amine 12 · 4 · 2 · 1" } },
    };
    const f = renderNotification(report, tr("fr"), "fr");
    expect(f.body).toBe("18/11 — premiers messages · oui · en ligne : Amine 4 · 3 · 1 ‖ Agences (appels · jointes · intéressées · inscrites ou publiées) : Amine 12 · 4 · 2 · 1");
    const a = renderNotification(report, tr("ar"), "ar");
    expect(a.body).toContain("Amine 12 · 4 · 2 · 1");
    expect(a.body).not.toContain("{agencies}");
  });
});
