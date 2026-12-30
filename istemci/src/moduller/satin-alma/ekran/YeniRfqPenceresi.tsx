import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TD_DURUM_ADLARI, TD_SECILEBILIRLIK, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { AramaliSecim, Dugme, FormHucre, FormIzgara, FormKarti, FormPenceresi, HizliGirdi, IsaretKutusu, Secim, type FormOzetSatiri, useFirmaLogoSecimi } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { useForm } from '../../../ortak/veri/form.ts';
import { pasifEki } from '../merkez/calc.ts';
import { FIRMA_KARTLARI, S } from '../merkez/store.ts';
import type { PurchaseRequest, Supplier } from '../merkez/tipler.ts';
import { kartEslesmesi } from '../merkez/onayli-ekran.ts';
import { go, rfqSuggestions, tedarikcileriEkle } from '../merkez/ui.ts';
import { DurumRozeti, TD_LISTE_ANAHTARI } from '../tedarikciler/degerlendirme/ortak.tsx';
import { addDays, fmtDate, todayStr } from '../merkez/util.ts';
import './yeni-rfq.css';

// 4418 D8 (kullanıcı 19:54Z): Teklifler'de "Yeni RFQ" ayrı sayfa değil, pencere. Teklif istenmemiş taslak talep seçilir, tedarikçiler
// ve son cevap tarihi girilir; kayıt tedarikçileri ekler, teklif istemez (4450): form ya da e-posta talebin teklif tablosundan gider.
// 4508 (A): tedarikçi adıyla aranıp eklenir; her tedarikçiye istenecek kalemler tabloda işaretlenir (varsayılan hepsi), form ve e-posta
// yalnız onları taşır.
interface Degerler { talep: string; sonTarih: string; tedarikciler: string[]; kalemler: Record<string, string[]> }

const HAZIR_GUN: readonly number[] = [2, 3];
const KALEMSIZ = 'Her tedarikçi için en az bir kalem seçin.';

export const rfqAdaylari = (): PurchaseRequest[] =>
  Object.values(S.requests).filter((r) => r.status === 'draft' && (r.items ?? []).length > 0 && (r.rfqs ?? []).length === 0)
    .sort((a, b) => b.no.localeCompare(a.no, 'tr'));

// 4508 D6 (4513 b, madde 7): liste süzülmez; onaylı (teklif "evet") firmalar kendi grubunun üstünde. Onaylı olmayan ya da değerlendirmesi
// olmayan firma seçilir, uyarı gösterilir; iz sunucuda yazılır. Değerlendirme listesi okunamazsa durum bilinmez: sıra ve uyarı yok.
type TdHaritasi = ReadonlyMap<string, TdDurumu | null>;
const tdDurumu = (td: TdHaritasi | null, id: string): TdDurumu | null | undefined => (td === null ? undefined : td.get(id) ?? null);
const onayliMi = (d: TdDurumu | null | undefined): boolean => d !== undefined && d !== null && TD_SECILEBILIRLIK[d].teklif === 'evet';
const durumEki = (d: TdDurumu | null | undefined): string => (d === undefined ? '' : ` · ${d === null ? 'Değerlendirme yok' : TD_DURUM_ADLARI[d]}`);
const onaylilarUstte = <T,>(liste: readonly T[], id: (x: T) => string, td: TdHaritasi | null): T[] =>
  [...liste].sort((a, b) => Number(onayliMi(tdDurumu(td, id(b)))) - Number(onayliMi(tdDurumu(td, id(a)))));
export const tdUyarisi = (d: TdDurumu | null | undefined): string | null => {
  if (d === undefined || onayliMi(d)) return null;
  const once = d === null ? 'Değerlendirmesi yok' : `Onaylı değil (${TD_DURUM_ADLARI[d]})`;
  return d !== null && TD_SECILEBILIRLIK[d].siparis === 'hayir'
    ? `${once}; teklif istenebilir ama bu firmaya sipariş verilemez.`
    : `${once}; teklif istenebilir, seçim kaydedilir.`;
};

const firmaEtiketi = (s: Supplier) => `${s.name}${pasifEki(s)}${s.status === 'suspended' ? ' (askıda)' : ''}`;

interface Ozellikler { acik: boolean; kapat: () => void; talep?: PurchaseRequest }

// Pencere sayfada durur ve form belleği kapanınca silinmez; her açılışta form yeniden kurulur. Önceki seçim kalsa
// sonraki kayıt o tedarikçiyi de yazar, son cevap tarihini değiştirirdi (5617).
export function YeniRfqPenceresi(o: Ozellikler) {
  const [acilis, acilisYaz] = useState({ no: 0, acik: o.acik });
  if (acilis.acik !== o.acik) acilisYaz({ no: acilis.no + (o.acik ? 1 : 0), acik: o.acik });
  return <RfqFormu key={acilis.no} {...o} />;
}

// 4442: `talep` verilince pencere o talebe tedarikçi ekler (teklif tablosunun "Tedarikçi ekle"si): talep seçimi yok, teklif istenmiş
// firmalar listede yok, kayıttan sonra sayfa değişmez.
function RfqFormu({ acik, kapat, talep }: Ozellikler) {
  const form = useForm<Degerler, string>({
    ilk: { talep: talep?.id ?? '', sonTarih: addDays(todayStr(), 3), tedarikciler: [], kalemler: {} },
    dogrula: (d): Record<string, string> => ({
      ...(d.talep ? {} : { talep: 'Talep seçin.' }),
      ...(d.sonTarih === '' ? { sonTarih: 'Son cevap tarihini girin.' } : d.sonTarih < todayStr() ? { sonTarih: 'Son cevap tarihi bugünden önce olamaz.' } : {}),
      ...(!d.tedarikciler.length ? { tedarikciler: 'En az bir tedarikçi seçin.' } : d.tedarikciler.some((f) => !(d.kalemler[f] ?? []).length) ? { tedarikciler: KALEMSIZ } : {}),
    }),
    kaydet: (d) => {
      const r = S.requests[d.talep];
      if (!r) return Promise.reject(new Error('Talep bulunamadı.'));
      tedarikcileriEkle(r, d.tedarikciler, d.sonTarih, Object.fromEntries(d.tedarikciler.map((f) => [f, d.kalemler[f] ?? []])));
      return Promise.resolve(d.talep);
    },
    // Kaydedilen talebin teklif toplama sayfası açılır (Teklifler'den talebe girişle aynı).
    basarili: (id) => { kapat(); if (!talep) go('request', id, 'quotes'); },
    hataIletisi: 'Tedarikçiler eklenemedi.',
  });
  const tdSorgu = useQuery({ queryKey: TD_LISTE_ANAHTARI, queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri'), enabled: acik });
  const td: TdHaritasi | null = Array.isArray(tdSorgu.data?.firmalar) ? new Map(tdSorgu.data.firmalar.map((f) => [String(f.id), f.durum])) : null;
  const adaylar = rfqAdaylari();
  const r = form.degerler.talep ? S.requests[form.degerler.talep] : undefined;
  const istendi = new Set([...(r?.rfqs ?? []).map((x) => x.supplierId), ...(r?.quotes ?? []).map((q) => q.supplierId)]);
  const oneri = r ? rfqSuggestions(r).map((o) => o.id).filter((id) => !istendi.has(id)) : [];
  const digerleri = onaylilarUstte(Object.values(S.suppliers).filter((s) => !oneri.includes(s.id) && !istendi.has(s.id)).sort((a, b) => a.name.localeCompare(b.name, 'tr')), (x) => x.id, td);
  const secili = new Set(form.degerler.tedarikciler);
  const kalemler = r?.items ?? [];
  const hepsi = () => kalemler.map((k) => k.id);
  const ekle = (id: string) => {
    if (!id || secili.has(id)) return;
    form.degistir({ tedarikciler: [...form.degerler.tedarikciler, id], kalemler: { ...form.degerler.kalemler, [id]: hepsi() } });
  };
  const kaldir = (id: string) => {
    const { [id]: _k, ...kalan } = form.degerler.kalemler;
    form.degistir({ tedarikciler: form.degerler.tedarikciler.filter((x) => x !== id), kalemler: kalan });
  };
  // 4508 D4: CORE'da olmayan firma Logo'da da aranır (yalnız CORE'da olmayan ve alınabilen cariler); seçilince Logo'dan alma penceresi açılır,
  // kayıtla firma seçilebilir firmalara eklenir ve tabloya gelir. Tedarikçi satırını istek kaydı sunucuda kurar.
  const [ara, araYaz] = useState('');
  const logo = useFirmaLogoSecimi(ara, { tur: 'tedarikci', alindiSonra: (f) => {
    const id = String(f.id);
    if (!S.suppliers[id] && !FIRMA_KARTLARI.some((x) => x.id === id)) FIRMA_KARTLARI.push({ id, ad: f.ad });
    ekle(id);
  } });
  const kalemYaz = (f: string, liste: string[]) => { form.degistir({ kalemler: { ...form.degerler.kalemler, [f]: liste } }); };
  const kalemIsaretle = (f: string, k: string, acikMi: boolean) => {
    const once = form.degerler.kalemler[f] ?? [];
    // Talep sırası korunur: form ve tablo kalemleri aynı sırayla gösterir.
    kalemYaz(f, kalemler.map((x) => x.id).filter((x) => (x === k ? acikMi : once.includes(x))));
  };
  // 4466: kartında kalemin kategorisini beyan eden firmanın nedeni etikette düz metin; seçim engellenmez.
  const kartNedeni = (k: readonly string[] | undefined): string => { const e = r ? kartEslesmesi(r, k) : []; return e.length ? ` · Firma kartı: ${e.join(', ')}` : ''; };
  // Satın almada tedarikçi kaydı olmayan firma kartı da istenebilir (eski toplu tablonun "Firma kartlarından" grubu).
  // 4466: kalemin kategorisini kartında beyan edenler grubun üstünde (sıralama kararlı: aynı sınıfta gelen sıra korunur).
  const kartlar = (talep ? FIRMA_KARTLARI.filter((f) => !S.suppliers[f.id] && !istendi.has(f.id)) : [])
    .map((f) => ({ ...f, neden: kartNedeni(f.kartKategorileri) }))
    .sort((a, b) => Number(b.neden !== '') - Number(a.neden !== '') || Number(onayliMi(tdDurumu(td, b.id))) - Number(onayliMi(tdDurumu(td, a.id))));
  const adi = (id: string): string => { const t = S.suppliers[id]; return t ? firmaEtiketi(t) : FIRMA_KARTLARI.find((f) => f.id === id)?.ad ?? id; };
  // Önerilenler üstte, sonra öteki tedarikçiler, sonra firma kartları; seçilmiş olan listede yok. Arama ad ve ikinci satırda (neden) bakar.
  const secenekler = [
    ...onaylilarUstte(oneri, (id) => id, td).map((id) => S.suppliers[id]).filter((x): x is Supplier => x !== undefined)
      .map((x) => ({ deger: x.id, baslik: firmaEtiketi(x), alt: `Önerilen${durumEki(tdDurumu(td, x.id))}${kartNedeni(x.kartKategorileri)}` })),
    ...digerleri.map((x) => ({ deger: x.id, baslik: firmaEtiketi(x), alt: `Tedarikçi${durumEki(tdDurumu(td, x.id))}${kartNedeni(x.kartKategorileri)}` })),
    // Firma kartında grup adı nedenle aynı sözcüğü taşır: neden varsa yalnız neden yazılır.
    ...kartlar.map((f) => ({ deger: f.id, baslik: f.ad, alt: `${f.neden ? f.neden.slice(3) : 'Firma kartı'}${durumEki(tdDurumu(td, f.id))}` })),
    ...logo.secenekler.map((c) => ({ deger: `logo:${String(c.logoKayitNo)}`, baslik: c.ad, alt: `Logo · ${c.kod}` })),
  ].filter((x) => !secili.has(x.deger));
  const sec = (deger: string) => {
    const c = deger.startsWith('logo:') ? logo.secenekler.find((x) => `logo:${String(x.logoKayitNo)}` === deger) : undefined;
    if (c) logo.al(c); else ekle(deger);
  };
  const coreBos = !secenekler.some((x) => !x.deger.startsWith('logo:'));
  const logoDurumu = ara.trim() === '' ? null : logo.araniyor ? "Logo'da aranıyor…" : logo.ileti;
  const gun = form.degerler.sonTarih ? Math.round((Date.parse(form.degerler.sonTarih) - Date.parse(todayStr())) / 86_400_000) : null;
  const hata = form.hata('tedarikciler');
  const kalemsiz = form.degerler.tedarikciler.some((f) => !(form.degerler.kalemler[f] ?? []).length);
  const satirlar: FormOzetSatiri[] = [
    ...(talep ? [] : [{ ad: 'Talep', deger: r?.no ?? null, zorunlu: true, git: 'talep' }]),
    { ad: 'Son cevap tarihi', deger: form.degerler.sonTarih === '' ? null : fmtDate(form.degerler.sonTarih), zorunlu: true, git: 'son-tarih' },
    { ad: kalemsiz ? 'Kalem seçimi' : 'Tedarikçi', deger: form.degerler.tedarikciler.length === 0 || kalemsiz ? null : String(form.degerler.tedarikciler.length), zorunlu: true, git: 'tedarikciler' },
  ];
  return (
    <FormPenceresi acik={acik} kapat={kapat} baslik={talep ? `Tedarikçi ekle · ${talep.rfqNo ?? talep.no}` : 'Yeni RFQ'} form={form} kaydetMetni="Tedarikçileri ekle"
      ozetli={{ simge: 'users', sonuc: `${String(form.degerler.tedarikciler.length)} tedarikçi`, satirlar }}>
      <section className="tc-ozf-kart" aria-label={talep ? 'Son cevap' : 'Talep ve son cevap'}>
      <FormIzgara>
        {!talep && <FormHucre genislik="yarim" git="talep">
          <Secim etiket="Talep" required bosSecenek="Talep seçin" {...form.alan('talep')}
            ipucu={adaylar.length ? 'Teklif istenmemiş taslak talepler.' : 'Teklif istenecek taslak talep yok; talebi Talepler sayfasında açın.'}
            onChange={(e) => { form.degistir({ talep: e.target.value, tedarikciler: [], kalemler: {} }); }}
            secenekler={adaylar.map((a) => ({ deger: a.id, baslik: `${a.no} · ${a.title} (${String((a.items ?? []).length)} kalem)` }))} />
        </FormHucre>}
        <FormHucre genislik="yarim" git="son-tarih">
          <HizliGirdi etiket="Son cevap tarihi" tarih zorunlu enAz={todayStr()} deger={form.degerler.sonTarih} yaz={(sonTarih) => { form.degistir({ sonTarih }); }} hata={form.hata('sonTarih')}
            hazir={HAZIR_GUN.map((g) => ({ deger: addDays(todayStr(), g), ad: `+${String(g)} gün` }))}
            ipucu={gun !== null && gun >= 0 && !HAZIR_GUN.includes(gun) ? `${String(gun)} gün · ${fmtDate(form.degerler.sonTarih)}` : undefined} />
        </FormHucre>
      </FormIzgara>
      </section>
      <FormKarti simge="users" baslik="Tedarikçiler" not={r ? 'Adıyla arayıp ekleyin, istenecek kalemleri işaretleyin. Önerilen: bu kalemi daha önce veren ya da kategorisi tutan firma.' : 'Önce talebi seçin.'}>
        {r && (
          <div className="sa-yrfq" id="sa-yrfq-tedarikciler" data-git="tedarikciler" role="group" aria-label="Tedarikçiler" aria-describedby={hata ? 'sa-yrfq-hata' : undefined}>
            {/* 4508 D4: listede firma kalmasa da seçici durur; CORE'da olmayan firma adıyla Logo'da aranır. */}
            <div className="sa-yrfq-ara-satir"><AramaliSecim etiket="Tedarikçi ara" yerTutucu="Ad yazın" secenekler={secenekler} deger="" sec={sec} araDegisti={araYaz}
              baglanti={{ id: 'sa-yrfq-ara', 'aria-describedby': hata ? 'sa-yrfq-hata' : undefined, 'aria-invalid': hata !== undefined && !kalemsiz ? true : undefined }}
              ek={logoDurumu && <p className="tc-ksecici-ipucu" role="status">{logoDurumu}</p>} /></div>
            {coreBos && <p className="sa-yrfq-bos">{Object.keys(S.suppliers).length + kartlar.length > 0 ? "Listedeki bütün tedarikçiler eklendi; başka firmayı adıyla Logo'da arayın." : "Tedarikçi bulunamadı; adını yazıp Logo'da arayın."}</p>}
            {form.degerler.tedarikciler.length === 0 ? <p className="sa-yrfq-bos">Henüz tedarikçi seçilmedi.</p> : (
              <div className="sa-yrfq-matris-kap">
                <table className="sa-yrfq-matris" aria-label="Tedarikçi ve kalemler">
                  <thead><tr>
                    <th scope="col">Tedarikçi</th>
                    {kalemler.map((k, i) => <th key={k.id} scope="col" title={`${String(i + 1)}. ${k.name}`}><span className="sa-yrfq-kno">{String(i + 1)}</span> <span className="sa-yrfq-kad">{k.name}</span></th>)}
                    <th scope="col"><span className="sa-yrfq-gizli">İşlem</span></th>
                  </tr></thead>
                  <tbody>{form.degerler.tedarikciler.map((f) => {
                    const sec = form.degerler.kalemler[f] ?? [];
                    const d = tdDurumu(td, f);
                    const uyari = tdUyarisi(d);
                    return (
                      <tr key={f}>
                        <th scope="row">
                          <span className="sa-yrfq-firma">{adi(f)}{d !== undefined && <DurumRozeti durum={d} />}</span>
                          <small className={sec.length ? undefined : 'sa-yrfq-eksik'}>{sec.length ? `${String(sec.length)}/${String(kalemler.length)} kalem` : 'Kalem seçin'}</small>
                          {uyari && <small className="sa-yrfq-td-uyari" role="note">{uyari}</small>}
                        </th>
                        {kalemler.map((k, i) => (
                          <td key={k.id} data-baslik={`${String(i + 1)}. ${k.name}`}>
                            <IsaretKutusu etiket={`${adi(f)}: ${k.name}`} checked={sec.includes(k.id)} onChange={(e) => { kalemIsaretle(f, k.id, e.target.checked); }} />
                          </td>
                        ))}
                        <td className="sa-yrfq-satir-eylem">
                          <Dugme simge="check" disabled={sec.length === kalemler.length} onClick={() => { kalemYaz(f, hepsi()); }}>Tüm kalemler</Dugme>
                          <Dugme simge="x" aria-label={`${adi(f)} kaldır`} onClick={() => { kaldir(f); }} />
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
        {hata && <p id="sa-yrfq-hata" className="sa-yrfq-hata" role="alert">{hata}</p>}
        {logo.pencere}
      </FormKarti>
    </FormPenceresi>
  );
}
