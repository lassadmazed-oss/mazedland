import { describe, expect, it } from "vitest";
import { listingFields } from "@/lib/listings/input";
import {
  confirmBlockers,
  contactsLeft,
  dealWord,
  draftToListingBody,
  dropsLeadAccount,
  mayDeleteLead,
  mayDeleteLeadListing,
  extractPhones,
  fillTemplate,
  looksLikeAgency,
  normalizePhone,
  photoPathOf,
  propertyLine,
  publishBlockers,
  readDraft,
  startOfTunisiaDay,
  statusAfter,
  TEAM_ATTESTATION,
  unansweredQuestions,
} from "./model";
import { ASK_AGENCY_AR, ASK_AGENCY_FR, ASK_AR, ASK_FR, SMS_AR, SMS_FR } from "./templates";

describe("normalizePhone", () => {
  it("writes a Tunisian number as +216XXXXXXXX however it was typed", () => {
    expect(normalizePhone("58415521")).toBe("+21658415521");
    expect(normalizePhone("58 415 521")).toBe("+21658415521");
    expect(normalizePhone("+216 58 41 55 21")).toBe("+21658415521");
    expect(normalizePhone("0021658415521")).toBe("+21658415521");
    expect(normalizePhone("216-58-415-521")).toBe("+21658415521");
  });

  it("reads Arabic-Indic digits", () => {
    expect(normalizePhone("٥٨٤١٥٥٢١")).toBe("+21658415521");
  });

  it("refuses what is not an owner's line", () => {
    expect(normalizePhone("1234567")).toBeNull();
    expect(normalizePhone("80123456")).toBeNull(); // 8x: service lines
    expect(normalizePhone("+33612345678")).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone(undefined)).toBeNull();
  });
});

describe("extractPhones", () => {
  it("finds the numbers a post carries, once each, in order", () => {
    const post = "دار للبيع في صفاقس 350 000 د، للاتصال 58 415 521 أو 21658415521 وكذلك 98.124.111";
    expect(extractPhones(post)).toEqual(["+21658415521", "+21698124111"]);
  });

  it("does not read a price or a surface as a number", () => {
    expect(extractPhones("Villa 300 m² à 1 200 000 DT, 350000 négociable")).toEqual([]);
  });

  it("does not take eight digits out of a longer run", () => {
    expect(extractPhones("réf 1258415521999")).toEqual([]);
  });

  it("reads digits written in Arabic-Indic form", () => {
    expect(extractPhones("اتصل بـ ٩٨ ١٢٤ ١١١")).toEqual(["+21698124111"]);
  });
});

describe("fillTemplate", () => {
  it("fills the holes", () => {
    expect(fillTemplate("Bonjour {name}, {property}", { name: "Sami", property: "Villa" })).toBe("Bonjour Sami, Villa");
  });

  it("drops an empty hole and tidies what was around it", () => {
    expect(fillTemplate("Bonjour {name}, votre annonce ({property})", { name: "", property: "Villa" })).toBe(
      "Bonjour, votre annonce (Villa)",
    );
    expect(fillTemplate("سلام {name}، نحبو ({terms})", { name: undefined, terms: "" })).toBe("سلام، نحبو");
  });

  it("keeps the lines of an SMS", () => {
    const out = fillTemplate(SMS_FR, { link: "https://x/a", manage: "https://x/g/t", phone: "+21658415510" });
    expect(out.split("\n")).toHaveLength(3);
    expect(out).toContain("https://x/g/t");
  });

  it("ships messages with every hole the owner needs", () => {
    for (const t of [ASK_AR, ASK_FR]) {
      expect(t).toContain("{property}");
      expect(t).toContain("{deal}");
      expect(t).toContain("{terms}");
    }
    for (const t of [SMS_AR, SMS_FR]) {
      expect(t).toContain("{link}");
      expect(t).toContain("{manage}");
    }
  });
});

describe("readDraft", () => {
  it("reads anything stored without trusting it", () => {
    const d = readDraft({ deal: "rent", price: "1200", areaSqm: -3, rooms: 3, legal: { titled: true, x: true }, questions: ["السوم؟", 5, ""] });
    expect(d.deal).toBe("rent");
    expect(d.price).toBe(1200);
    expect(d.areaSqm).toBeNull();
    expect(d.rooms).toBe(3);
    expect(d.legal).toEqual({ titled: true });
    expect(d.questions).toEqual(["السوم؟"]);
    expect(readDraft(null).deal).toBe("sale");
  });

  // 2026-12-05: « 1 » typed for « I don't know » put « 1 m² » on 1 959 annonces.
  it("saves an area under the console's floor as no area", () => {
    expect(readDraft({ areaSqm: 1 }, { minArea: 10 }).areaSqm).toBeNull();
    expect(readDraft({ areaSqm: "9" }, { minArea: 10 }).areaSqm).toBeNull();
    expect(readDraft({ areaSqm: 10 }, { minArea: 10 }).areaSqm).toBe(10);
    expect(readDraft({ areaSqm: 180 }, { minArea: 10 }).areaSqm).toBe(180);
    // Read back without a floor (display, sync), a stored value is kept as it is.
    expect(readDraft({ areaSqm: 6 }).areaSqm).toBe(6);
    expect(readDraft({ areaSqm: 0 }, { minArea: 0 }).areaSqm).toBeNull();
  });

  it("keeps « السوم عند الطلب » chosen on purpose, and then no amount", () => {
    expect(readDraft({ price: 250000 })).toMatchObject({ price: 250000, priceOnRequest: false });
    expect(readDraft({ priceOnRequest: true })).toMatchObject({ price: null, priceOnRequest: true });
    // The choice wins over a number left in the box.
    expect(readDraft({ priceOnRequest: true, price: 250000 })).toMatchObject({ price: null, priceOnRequest: true });
    expect(readDraft({ priceOnRequest: "yes" }).priceOnRequest).toBe(false);
  });

  it("saves a price under the console's floor as « sur demande », never « 1 DT »", () => {
    expect(readDraft({ price: 1 }, { minPrice: 50 })).toMatchObject({ price: null, priceOnRequest: true });
    expect(readDraft({ price: "0" }, { minPrice: 50 })).toMatchObject({ price: null, priceOnRequest: true });
    expect(readDraft({ price: 50 }, { minPrice: 50 })).toMatchObject({ price: 50, priceOnRequest: false });
    // Read back without a floor (display, sync), a stored value is kept as it is.
    expect(readDraft({ price: 1 })).toMatchObject({ price: 1, priceOnRequest: false });
  });

  it("keeps « المساحة عند الطلب » chosen on purpose, and then no area (2026-12-07)", () => {
    expect(readDraft({ areaSqm: 120 })).toMatchObject({ areaSqm: 120, areaOnRequest: false });
    expect(readDraft({ areaOnRequest: true })).toMatchObject({ areaSqm: null, areaOnRequest: true });
    // The choice wins over a number left in the box.
    expect(readDraft({ areaOnRequest: true, areaSqm: 120 }, { minArea: 10 })).toMatchObject({ areaSqm: null, areaOnRequest: true });
    expect(readDraft({ areaOnRequest: "yes" }).areaOnRequest).toBe(false);
  });
});

describe("draftToListingBody", () => {
  const draft = readDraft({
    deal: "sale", categorySlug: "maisons", governorate: "Sfax", delegation: "Sfax Ville", price: 350000, areaSqm: 180,
    rooms: 3, legal: { titled: true }, title: "دار 180 م² · صفاقس", description: "دار قريبة من الطريق.",
  });

  it("gives the columns a seller's own form would", () => {
    const fields = listingFields(draftToListingBody(draft, { categoryId: "cat-1", contactName: "Sami", contactPhone: "+21658415521" }));
    expect(fields.category_id).toBe("cat-1");
    expect(fields.title).toBe("دار 180 م² · صفاقس");
    expect(fields.price).toBe(350000);
    expect(fields.price_on_request).toBe(false);
    expect(fields.governorate).toBe("Sfax");
    expect(fields.attributes).toEqual({ area_sqm: 180, rooms: 3, titled: true });
    expect(fields.contact_phone).toBe("+21658415521");
    expect(fields.seller_attestation_version).toBe(TEAM_ATTESTATION);
  });

  it("puts « sur demande » on the annonce when the team chose it", () => {
    const asked = readDraft({ ...draft, priceOnRequest: true });
    const fields = listingFields(draftToListingBody(asked, { categoryId: "cat-1", contactName: null, contactPhone: "+21658415521" }));
    expect(fields.price).toBeNull();
    expect(fields.price_on_request).toBe(true);
  });

  it("leaves a price the post did not give as « sur demande », never a guess", () => {
    const fields = listingFields(draftToListingBody({ ...draft, price: null }, { categoryId: "c", contactName: null, contactPhone: "+21658415521" }));
    expect(fields.price).toBeNull();
    expect(fields.price_on_request).toBe(true);
  });

  it("asks an immeuble neither pieces nor bathrooms: its flats are told by units (0232)", () => {
    const building = readDraft({ ...draft, categorySlug: "immeubles", rooms: 4, bathrooms: 2, levels: 4 });
    const fields = listingFields(draftToListingBody(building, { categoryId: "c", contactName: null, contactPhone: "+21658415521" }));
    expect(fields.attributes).toEqual({ area_sqm: 180, levels: 4, titled: true });
  });

  it("carries the rent facts only for a rent", () => {
    const rent = readDraft({ ...draft, deal: "rent", price: 900, deposit: 1800, furnished: "furnished" });
    const f = listingFields(draftToListingBody(rent, { categoryId: "c", contactName: null, contactPhone: "+21658415521" }));
    expect(f.deal_type).toBe("rent");
    expect(f.deposit_amount).toBe(1800);
    const sale = listingFields(draftToListingBody(draft, { categoryId: "c", contactName: null, contactPhone: "+21658415521" }));
    expect(sale.deposit_amount).toBeNull();
  });
});

describe("confirmBlockers", () => {
  const draft = readDraft({ categorySlug: "maisons", governorate: "Sfax", title: "دار" });
  const ok = { status: "contacted" as const, phone: "+21658415521", doNotContact: false, draft, reply: "نعم موافق", channel: "whatsapp" as const };

  it("lets a contacted lead with its proof through", () => {
    expect(confirmBlockers(ok)).toEqual([]);
    expect(confirmBlockers({ ...ok, status: "to_contact" })).toEqual([]);
  });

  it("asks for the owner's own words, the channel, and a number that may be written to", () => {
    expect(confirmBlockers({ ...ok, reply: " " })).toContain("no_reply");
    expect(confirmBlockers({ ...ok, channel: null })).toContain("no_channel");
    expect(confirmBlockers({ ...ok, phone: null })).toContain("no_phone");
    expect(confirmBlockers({ ...ok, doNotContact: true })).toContain("do_not_contact");
  });

  it("asks for what the annonce cannot do without", () => {
    expect(confirmBlockers({ ...ok, draft: readDraft({}) })).toEqual(["no_category", "no_governorate", "no_title"]);
  });

  it("does not let a building be let: it is sold (0232)", () => {
    const building = readDraft({ categorySlug: "immeubles", governorate: "Sfax", title: "عمارة", deal: "sale" });
    expect(confirmBlockers({ ...ok, draft: building })).toEqual([]);
    expect(confirmBlockers({ ...ok, draft: { ...building, deal: "rent" } })).toEqual(["category_sale_only"]);
    // Every other category may be let.
    expect(confirmBlockers({ ...ok, draft: { ...draft, deal: "rent" } })).toEqual([]);
  });

  it("is only for a lead that has not said yes already", () => {
    expect(confirmBlockers({ ...ok, status: "confirmed" })).toContain("wrong_step");
    expect(confirmBlockers({ ...ok, status: "declined" })).toContain("wrong_step");
    expect(confirmBlockers({ ...ok, status: "online" })).toContain("wrong_step");
  });
});

describe("publishBlockers", () => {
  const base = { status: "confirmed" as const, hasListing: true, photoCount: 3, minPhotos: 3, photosChecked: true, draft: readDraft({ price: 100000 }) };

  it("opens when the yes is recorded, the photos are in and checked", () => {
    expect(publishBlockers(base)).toEqual([]);
  });

  it("holds the site's own minimum of photos, and at least one", () => {
    expect(publishBlockers({ ...base, photoCount: 2 })).toEqual(["photos"]);
    expect(publishBlockers({ ...base, photoCount: 0, minPhotos: 0 })).toEqual(["photos"]);
  });

  it("wants the photos looked at: no phone number, no other agency's mark", () => {
    expect(publishBlockers({ ...base, photosChecked: false })).toEqual(["photos_not_checked"]);
  });

  it("does not publish before the yes, or without a price", () => {
    expect(publishBlockers({ ...base, status: "contacted" })).toContain("wrong_step");
    expect(publishBlockers({ ...base, hasListing: false })).toContain("no_listing");
    expect(publishBlockers({ ...base, draft: readDraft({}) })).toContain("no_price");
  });

  it("publishes « السوم عند الطلب » when the site offers it for the deal", () => {
    const asked = readDraft({ priceOnRequest: true });
    expect(publishBlockers({ ...base, draft: asked })).toEqual([]);
    expect(publishBlockers({ ...base, draft: asked, onRequestAllowed: true })).toEqual([]);
    expect(publishBlockers({ ...base, draft: asked, onRequestAllowed: false })).toEqual(["no_price"]);
  });

  it("wants an area where the category asks one, or « المساحة عند الطلب » (2026-12-07)", () => {
    const noArea = readDraft({ price: 100000 });
    expect(publishBlockers({ ...base, draft: noArea })).toEqual([]);
    expect(publishBlockers({ ...base, draft: noArea, areaRequired: true })).toEqual(["no_area"]);
    expect(publishBlockers({ ...base, draft: readDraft({ price: 100000, areaSqm: 120 }), areaRequired: true })).toEqual([]);
    const asked = readDraft({ price: 100000, areaOnRequest: true });
    expect(publishBlockers({ ...base, draft: asked, areaRequired: true })).toEqual([]);
    expect(publishBlockers({ ...base, draft: asked, areaRequired: true, areaOnRequestAllowed: true })).toEqual([]);
    // The console's switch off (prospect_area_on_request): the area must be typed.
    expect(publishBlockers({ ...base, draft: asked, areaRequired: true, areaOnRequestAllowed: false })).toEqual(["no_area"]);
    // Both figures unknown: both buttons.
    expect(publishBlockers({ ...base, draft: readDraft({}), areaRequired: true })).toEqual(["no_price", "no_area"]);
  });
});

describe("unansweredQuestions (the check at « Publier »)", () => {
  const flat = [
    { field_key: "area_sqm", deal_types: null },
    { field_key: "rooms", deal_types: null },
  ];
  const bounds = (k: string, v: unknown) => k === "area_sqm" && Number(v) < 1;

  it("names every required answer missing or impossible", () => {
    expect(unansweredQuestions(flat, "sale", {}, { areaWaived: false, outOfBounds: bounds })).toEqual(["area_sqm", "rooms"]);
    expect(unansweredQuestions(flat, "sale", { area_sqm: 0, rooms: 3 }, { areaWaived: false, outOfBounds: bounds })).toEqual(["area_sqm"]);
    expect(unansweredQuestions(flat, "sale", { area_sqm: 90, rooms: 3 }, { areaWaived: false, outOfBounds: bounds })).toEqual([]);
  });

  it("lets the area go « عند الطلب », and only the area: the rooms are still asked", () => {
    expect(unansweredQuestions(flat, "rent", { rooms: 2 }, { areaWaived: true, outOfBounds: bounds })).toEqual([]);
    expect(unansweredQuestions(flat, "rent", {}, { areaWaived: true, outOfBounds: bounds })).toEqual(["rooms"]);
  });

  it("asks a question only for the deals it is set for", () => {
    const saleOnly = [{ field_key: "area_sqm", deal_types: ["sale"] }];
    expect(unansweredQuestions(saleOnly, "rent", {}, { areaWaived: false, outOfBounds: bounds })).toEqual([]);
    expect(unansweredQuestions(saleOnly, "sale", {}, { areaWaived: false, outOfBounds: bounds })).toEqual(["area_sqm"]);
  });
});

describe("statusAfter", () => {
  it("moves a lead along as things are recorded", () => {
    expect(statusAfter("to_contact", "contacted")).toBe("contacted");
    expect(statusAfter("to_contact", "no_answer")).toBe("contacted");
    expect(statusAfter("contacted", "thinking")).toBe("contacted");
    expect(statusAfter("contacted", "refused")).toBe("declined");
    expect(statusAfter("contacted", "wrong_number")).toBe("declined");
    expect(statusAfter("contacted", "confirmed")).toBe("confirmed");
    expect(statusAfter("confirmed", "published")).toBe("online");
  });

  it("never takes back a yes, nor an annonce that is online", () => {
    expect(statusAfter("confirmed", "refused")).toBe("confirmed");
    expect(statusAfter("online", "refused")).toBe("online");
    expect(statusAfter("online", "contacted")).toBe("online");
  });

  it("leaves a note where it found the lead", () => {
    expect(statusAfter("contacted", "note")).toBe("contacted");
  });

  it("counts an agency's interest as contact made, nothing more", () => {
    expect(statusAfter("to_contact", "interested")).toBe("contacted");
    expect(statusAfter("contacted", "interested")).toBe("contacted");
    expect(statusAfter("online", "interested")).toBe("online");
  });
});

describe("agence or particulier", () => {
  const draft = readDraft({ categorySlug: "maisons", governorate: "Sfax", title: "دار" });
  const ok = { status: "contacted" as const, phone: "+21658415521", doNotContact: false, draft, reply: "نعم", channel: "whatsapp" as const };

  it("never takes an agency's yes: nothing is published for it", () => {
    expect(confirmBlockers({ ...ok, isBroker: true })).toEqual(["is_agency"]);
    expect(confirmBlockers({ ...ok, isBroker: false })).toEqual([]);
    // the flag is optional: a caller that does not say is asking about an owner
    expect(confirmBlockers(ok)).toEqual([]);
  });

  it("guesses an agency from a commission, an office, the word itself, in both languages", () => {
    expect(looksLikeAgency("Villa à vendre, frais d'agence 2 %")).toBe(true);
    expect(looksLikeAgency("Agence Immobilière Les Jasmins")).toBe(true);
    expect(looksLikeAgency("Commission 1 mois")).toBe(true);
    expect(looksLikeAgency("وكالة النخيل العقارية")).toBe(true);
    expect(looksLikeAgency("نبيع دار، عمولة على المشتري")).toBe(true);
    expect(looksLikeAgency("للبيع دار في صفاقس مكتب")).toBe(true);
  });

  it("does not take a private owner for an agency", () => {
    expect(looksLikeAgency("Je vends ma maison à Sfax, 3 chambres, parking")).toBe(false);
    expect(looksLikeAgency("نبيع داري في صفاقس، 3 غرف")).toBe(false);
    expect(looksLikeAgency("")).toBe(false);
  });
});

describe("the day", () => {
  it("counts what is left of the daily cap", () => {
    expect(contactsLeft(30, 12)).toBe(18);
    expect(contactsLeft(30, 45)).toBe(0);
  });

  it("starts at midnight in Tunisia (UTC+1)", () => {
    expect(startOfTunisiaDay(new Date("2026-11-13T10:00:00Z"))).toBe("2026-11-12T23:00:00.000Z");
    expect(startOfTunisiaDay(new Date("2026-11-13T23:30:00Z"))).toBe("2026-11-13T23:00:00.000Z");
  });
});

describe("propertyLine", () => {
  it("names the property by its title, else by what is known", () => {
    expect(propertyLine(readDraft({ title: "دار 180 م²" }))).toBe("دار 180 م²");
    expect(propertyLine(readDraft({ governorate: "Sfax", areaSqm: 200 }))).toBe("Sfax · 200 m²");
  });
});

describe("photoPathOf", () => {
  const seller = "587dbe08-1ad6-43d7-9a4d-151657ef537e";

  it("keeps a path the publish form would write into the owner's own folder", () => {
    expect(photoPathOf(seller, `${seller}/annonce-1794584929437-723878-0.webp`)).toBe(`${seller}/annonce-1794584929437-723878-0.webp`);
  });

  it("drops a path in someone else's folder, a traversal, or anything not shaped like a photo", () => {
    expect(photoPathOf(seller, "00000000-0000-0000-0000-000000000000/annonce-1-2-0.webp")).toBeNull();
    expect(photoPathOf(seller, `${seller}/../other/annonce-1-2-0.webp`)).toBeNull();
    expect(photoPathOf(seller, `${seller}/logo.png`)).toBeNull();
    expect(photoPathOf(seller, `${seller}/annonce-1-2-0.exe;rm`)).toBeNull();
    expect(photoPathOf(seller, 42)).toBeNull();
  });
});

describe("the first message", () => {
  const vars = { name: "سامي", property: "دار 180 م² · صفاقس", deal: dealWord("sale", "ar"), terms: "https://www.mazed.immo/ar/terms" };

  it("asks the owner, does not make him sign a statement, and names the site in Latin letters too", () => {
    const out = fillTemplate(ASK_AR, vars);
    expect(out).toContain("عسلامة سامي، معاك فريق مازد إيمو");
    expect(out).toContain("إعلانك للبيع (دار 180 م² · صفاقس)");
    expect(out).toContain("Mazed Immo");
    // The sentence the owner answers with: who they are, the terms, the photos.
    expect(out).toContain("«نعم، أنا [المالك / الوكيل]، موافق على شروط النشر ونسمحلكم تستعملوا تصاور البوست");
    expect(out).toContain("يكفي تقولنا «لا»");
    expect(out).not.toContain("نتكفّلو بكل شي");
    expect(out).not.toContain("المعلومات صحيحة");
    expect(out).toContain(vars.terms);
    expect(out).not.toMatch(/\{\w+\}/);
  });

  it("says the same in French", () => {
    const out = fillTemplate(ASK_FR, { ...vars, name: "Sami", property: "Villa 300 m²", deal: dealWord("rent", "fr") });
    expect(out).toContain("votre annonce à louer (Villa 300 m²)");
    expect(out).toContain("propriétaire ou son mandataire");
    expect(out).not.toContain("attestez");
  });

  it("tidies the sentence when the deal is not known", () => {
    expect(fillTemplate(ASK_FR, { ...vars, deal: "" })).toContain("votre annonce (");
  });

  it("keeps the Arabic message's paragraphs, and reads well without a name", () => {
    const out = fillTemplate(ASK_AR, { ...vars, name: "" });
    expect(out.split("\n\n")).toHaveLength(6);
    expect(out.startsWith("عسلامة، معاك")).toBe(true);
    expect(out.endsWith("يعيشك، وبالتوفيق!")).toBe(true);
  });

  describe("to an agency", () => {
    const link = "https://www.mazed.immo/ar/pro";

    it("is another message: it invites the agency to open an agence, and asks for no yes", () => {
      const ar = fillTemplate(ASK_AGENCY_AR, { name: "وكالة النخيل", link });
      expect(ar).toContain("وكالة النخيل");
      expect(ar).toContain(link);
      expect(ar).toContain("Mazed Immo");
      expect(ar).not.toMatch(/\{\w+\}/);
      // nothing of the owner's message: no annonce of theirs, no terms to accept
      expect(ar).not.toContain("ننشروه");
      expect(ar).not.toContain("شروط النشر");
      expect(ASK_AGENCY_AR).not.toBe(ASK_AR);
    });

    it("keeps the owner's paragraphs in Arabic, the link on a line of its own", () => {
      const ar = fillTemplate(ASK_AGENCY_AR, { name: "", link });
      expect(ar.startsWith("عسلامة، معاكم فريق مازد إيمو")).toBe(true);
      expect(ar).toContain("Mazed Immo Pro");
      expect(ar).toContain(`هنا 👇\n${link}\n\n`);
      expect(ar.split("\n\n")).toHaveLength(5);
    });

    it("says the same in French", () => {
      const fr = fillTemplate(ASK_AGENCY_FR, { name: "Agence Palmier", link: "https://www.mazed.immo/fr/pro" });
      expect(fr).toContain("Agence Palmier");
      expect(fr).toContain("https://www.mazed.immo/fr/pro");
      expect(fr).toContain("Mazed Immo");
      expect(fr).not.toMatch(/\{\w+\}/);
      expect(fr).not.toContain("votre annonce");
    });

    it("writes no figure of the offer: the page the link opens shows the real ones", () => {
      expect(ASK_AGENCY_AR).not.toMatch(/\d/);
      expect(ASK_AGENCY_FR).not.toMatch(/\d/);
    });
  });

  it("says what the annonce is for, in each language", () => {
    expect(dealWord("sale", "ar")).toBe("للبيع");
    expect(dealWord("rent", "ar")).toBe("للكراء");
    expect(dealWord("sale", "fr")).toBe("à vendre");
    expect(dealWord("rent", "fr")).toBe("à louer");
  });
});

describe("« فسخ »: taking a lead off the board", () => {
  it("removes any lead until it is online", () => {
    for (const s of ["to_contact", "contacted", "confirmed", "declined"]) expect(mayDeleteLead(s)).toBe(true);
    expect(mayDeleteLead("online")).toBe(false);
    expect(mayDeleteLead("deleted")).toBe(false);
  });

  it("takes the annonce made at the yes only while it never was public", () => {
    expect(mayDeleteLeadListing({ status: "draft", published_at: null })).toBe(true);
    expect(mayDeleteLeadListing({ status: "pending_review", published_at: null })).toBe(true);
    expect(mayDeleteLeadListing({ status: "rejected", published_at: null })).toBe(true);
    expect(mayDeleteLeadListing({ status: "published", published_at: "2026-12-01T10:00:00Z" })).toBe(false);
    expect(mayDeleteLeadListing({ status: "sold", published_at: null })).toBe(false);
    // Archived after it was online: it was public, it stays.
    expect(mayDeleteLeadListing({ status: "archived", published_at: "2026-11-01T10:00:00Z" })).toBe(false);
  });

  it("takes the account only when nothing else of it exists", () => {
    const untouched = { signedIn: false, isAdmin: false, listings: 0, otherLeads: 0, requests: 0, shops: 0, memberships: 0, payments: 0 };
    expect(dropsLeadAccount(untouched)).toBe(true);
    expect(dropsLeadAccount({ ...untouched, signedIn: true })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, isAdmin: true })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, listings: 1 })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, otherLeads: 1 })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, requests: 1 })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, shops: 1 })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, memberships: 1 })).toBe(false);
    expect(dropsLeadAccount({ ...untouched, payments: 1 })).toBe(false);
  });
});
