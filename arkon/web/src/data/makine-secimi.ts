/* Makine seçimi (kart #1148, 4693). Makineli istasyonda CORE kilidi makinededir: işi hangi makinede çalıştıracağını operatör seçer. Bir iş tek
   makineye yazılır: iki makinede açılan işin sayımı hiçbir makineye yazılamıyordu. Seçmezse işe atanmış makine kullanılır (sunucu karar verir; ekran seçilmemişliği `mcs` göndermeyerek söyler). Tek makineli istasyonda seçim yoktur. Seçim yalnız
   çalışmaya geçiş kaydına girer: çalışan işte makine değişmez (başka makineye geçmek önce durdurmak ister). */
export interface SecilebilirMakine { id: string; name?: string }

export const makineSecimiGorunur = (makineler: readonly SecilebilirMakine[], durum: string | undefined): boolean =>
  makineler.length >= 2 && durum !== 'running';

// Yeni makine eskisinin yerine geçer; seçili makineye yeniden dokunmak seçimi bırakır.
export const secimiDegistir = (secili: readonly string[], id: string): string[] => (secili.includes(id) ? [] : [id]);

// İşin sunucuda açık, yoksa son kapanan çalışmasının makineleri (paketin `tmi.calisilanMakineler` alanı). 4693 öncesinde açılmış işte birden çok olabilir.
export const calisilanMakineler = (p: { tmi?: object | null } | null | undefined): string[] => {
  const v = (p?.tmi as { calisilanMakineler?: unknown } | null | undefined)?.calisilanMakineler;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
};

// 2046 a: seçici kişinin çalışabildiği makineleri gösterir (sunucunun `makineler` listesi). Liste yoksa (yönetici, eski sunucu) süzülmez;
// son söz başlatma komutundadır.
export const calisabildigiMakineler = <T extends SecilebilirMakine>(makineler: readonly T[], yetkin: readonly string[] | null | undefined): T[] =>
  yetkin == null ? [...makineler] : makineler.filter((m) => yetkin.includes(m.id));

/* 2055 a: makinesi olan istasyonda iş makinesiz başlamaz. İstasyonda tek makine varsa sunucu onu kendisi alır; birden çok makinede
   seçim ya da planın atadığı makine gerekir. Kişinin çalışabildiği tek makine kalıyorsa seçici görünmez, o makine kayda yazılır.
   İnsanlı istasyonu ekran bilmez: son söz başlatma komutundadır. */
export function baslatmaMakineReddi(
  tum: readonly SecilebilirMakine[], secilebilir: readonly SecilebilirMakine[], secili: readonly string[], atanan: string | null | undefined,
): string | null {
  if (tum.length < 2 || atanan || secili.length > 0 || secilebilir.length === 1) return null;
  return secilebilir.length === 0 ? 'Bu istasyonda çalışabileceğiniz makine yok · amirinize bildirin' : 'Makine seçin · bu istasyonda iş makinesiz başlatılamaz';
}

export const varsayilanSecim = (tum: readonly SecilebilirMakine[], secilebilir: readonly SecilebilirMakine[], secili: readonly string[]): string[] =>
  secili.length === 0 && tum.length >= 2 && secilebilir.length === 1 ? [secilebilir[0]!.id] : [...secili];

// İstasyon ya da iş değişince istasyonda olmayan makine seçimde kalmaz.
export const seciliMakineler = (secili: readonly string[], makineler: readonly SecilebilirMakine[]): string[] =>
  secili.filter((id) => makineler.some((m) => m.id === id));

// Çalışmaya geçiş kaydındaki `mcs`: seçim yoksa alan hiç gönderilmez (undefined).
export const kayittakiMakineler = (secili: readonly string[], makineler: readonly SecilebilirMakine[], durum: string | undefined): string[] | undefined => {
  const gecerli = seciliMakineler(secili, makineler);
  return durum === 'running' && gecerli.length > 0 ? gecerli : undefined;
};

// `hal`: seçilmezse kullanılacak makinenin bozukSifati; adının önüne yazılır.
export function secimOzeti(secili: readonly string[], atanan: string | null | undefined, calisilan: readonly string[] = [], hal: string | null = null): string {
  const on = hal === null ? '' : `${hal} `;
  if (secili.length > 0) return `İş ${secili[0]} makinesine yazılır`;
  if (calisilan.length === 1) return `Seçilmezse son çalıştığı ${on}${calisilan[0]} makinesinde sürer`;
  if (calisilan.length > 1) return `Son olarak ${calisilan.join(' ve ')} makinelerinde çalıştı; birini seçin`;
  return atanan ? `Seçilmezse ${on}${atanan} makinesinde başlar` : 'Seçilmezse işe atanmış makinede başlar';
}

/* 393 d: başka emre önümüzdeki saatlerde ayrılmış makinede başlatmayı sunucu reddeder. Seçici aynı kuraldan gelen ayrımları
   (GET /arkon/makine-ayrimlari) baştan gösterir: planın makinesi etiketli, ayrılmış makine kilitli ve seçilemez. Ayrım okunamazsa
   (çevrimdışı, eski sunucu) seçici bugünkü gibidir; son söz başlatma komutundadır. */
export interface MakineAyrimi { mc: string; emirNo: string; opNo: number; baslangic: string }
export interface BozukMakine { mc: string; durum: 'ariza' | 'bakim'; aciklama: string | null }
export interface MakineAyrimlari { planMakinesi: string | null; ayrimlar: MakineAyrimi[]; bozuklar?: BozukMakine[] }
// Ayrım saatle değişir (4 saatlik pencere kayar, plan canlıya alınır): seçici açıkken dakikada bir yeniden okunur.
export const AYRIM_YENILEME_MS = 60_000;

export const makineAyrimi = (ayrim: MakineAyrimlari | null | undefined, id: string): MakineAyrimi | null =>
  ayrim?.ayrimlar.find((a) => a.mc === id) ?? null;

export const bozukMakine = (ayrim: MakineAyrimlari | null | undefined, id: string | null): BozukMakine | null =>
  ayrim?.bozuklar?.find((b) => b.mc === id) ?? null;
// Seçilen makine sonradan arızalanırsa seçimden düşer: sunucu onu reddeder.
export const calisirSecim = (secili: readonly string[], ayrim: MakineAyrimlari | null | undefined): string[] =>
  secili.filter((id) => bozukMakine(ayrim, id) === null);
export const bozukEtiketi = (b: BozukMakine): string => (b.durum === 'ariza' ? 'arızalı' : 'bakımda');
export const bozukSifati = (b: BozukMakine): string => (b.durum === 'ariza' ? 'arızalı' : 'bakımdaki');

// Ayrım seçimden sonra gelirse kilitli makine seçimde kalmaz: kayıt onu göndermez.
export const kilitsizSecim = (secili: readonly string[], ayrim: MakineAyrimlari | null | undefined): string[] =>
  secili.filter((id) => makineAyrimi(ayrim, id) === null);

export const ayrimEtiketi = (a: MakineAyrimi, saat: (an: number) => string): string => `${saat(Date.parse(a.baslangic))} · ${a.emirNo}`;
export const ayrimAciklamasi = (a: MakineAyrimi, saat: (an: number) => string): string =>
  `Başka işe ayrılmış: ${a.emirNo} op ${a.opNo}, başlangıç ${saat(Date.parse(a.baslangic))}. Bu makinede başlatılamaz.`;
