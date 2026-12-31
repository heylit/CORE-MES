import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmKarantinaPartileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { AsamaSeridi, Bant, BilgiListesi, Dugme, Menu, OnayPenceresi, Rozet, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { KaydaBagliFormlar } from '../../../formlar/disari.ts';
import { trd, zamanKisa } from '../bicim.ts';
import { DofBelgesi } from '../dof/DofBelgesi.tsx';
import { DofFormu } from '../dof/DofFormu.tsx';
import { adimSayisi } from '../dof/dof-kurallari.ts';
import { Ekler } from '../Ekler.tsx';
import { GecmisPenceresi } from '../GecmisPenceresi.tsx';
import { bugun, ciddiyetTonu, kilitliMi } from '../kurallar.ts';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { Damga } from '../KayitListesi.tsx';
import { useKarantinaSorulari } from '../ncr/KarantinaSorulari.tsx';
import { NcrBelgesi } from '../ncr/NcrBelgesi.tsx';
import { NcrFormu } from '../ncr/NcrFormu.tsx';
import { dofOnDegerleri } from '../ncr/ncr-kurallari.ts';
import { useOnizleme } from '../Onizleme.tsx';
import { KAPALI } from '../sabitler.ts';
import type { Dof, KmKoleksiyonu, Ncr, Vir } from '../tipler.ts';
import { useKmKomutu, type KmKomutu, type KmVerisi } from '../veri.ts';
import { VirBelgesi } from '../vir/VirBelgesi.tsx';
import { VirFormu } from '../vir/VirFormu.tsx';
import { kararYazilmis, VIR_TASLAK } from '../vir/vir-kurallari.ts';
import type { KmYetkisi } from '../yetki.ts';
import {
  acikAsamalar, asama, ASAMA_ADI, CEVAP_GELDI, kapandiMi, kararsizMi, olayAdedi, olayGecikti, olayGunu, olayNo, olayParcasi, olaySorunu, virDurumu, type Asama, type Olay,
} from './asama.ts';
import { DofAdimi } from './DofAdimi.tsx';
import { KapanisAdimi, TalepKapanisi } from './KapanisAdimi.tsx';
import { KararAdimi } from './KararAdimi.tsx';
import { KurulAdimi } from './KurulAdimi.tsx';
import { MusteriAdimi } from './MusteriAdimi.tsx';
import { Bolum, SoruluPencere, useAdimYazimi } from './ortak.tsx';
import { ASAMA_TONU } from './tonlar.ts';
import { kisaKarar, sorulacakOnay, surenIsler } from './yazma.ts';
import '../dof/dof.css';
import '../ncr/ncr.css';
import './uygunsuzluk.css';

// Stoktan ne ayrıldığını söyleyen yeşil bildirim okunacak kadar kalır; sorun söyleyen kırmızı bildirim kapatılana dek durur.
export const AYIRMA_BILGISI_MS = 8000;

export interface AdimOzellikleri {
  veri: KmVerisi;
  yetki: KmYetkisi;
  komut: KmKomutu;
  o: Olay;
  // Uygunsuzluğu yazar; sunucunun etkilenen ve serbest kalacak parça sorularını sorar. null: kişi soruda vazgeçti, yazılmadı.
  ncrYaz: (n: Ncr) => Promise<object | null>;
}

const ADIMLAR = ['Bildirim', 'Ürün kararı', 'Müşteri onayı', 'DÖF', 'Kapanış'] as const;
const SIRA: Readonly<Record<Asama, number>> = { karar: 1, musteri: 2, dof: 3, kapanis: 4, kapali: 5 };
function serit(o: Olay, n: Ncr): { sira: number; bilgi: (string | null)[]; atlanan: number[] } {
  const sira = SIRA[asama(o)];
  const giden = o.virler.filter((v) => virDurumu(v) !== VIR_TASLAK), v = giden.at(-1), sorulan = o.virler.some((x) => virDurumu(x) === 'Müşteride');
  const acikDof = o.dofler.find((d) => !kapandiMi(d));
  return {
    sira, atlanan: [...(sira > 2 && giden.length === 0 ? [2] : []), ...(sira > 3 && o.dofler.length === 0 ? [3] : [])],
    bilgi: [
      n.tarih ? trd(n.tarih) : null, kararsizMi(n) ? (sorulan ? 'Müşteriye soruluyor' : null) : kisaKarar(n.mrb),
      v ? (virDurumu(v) === 'Müşteride' ? `${trd(v.gonderim)} gönderildi` : v.musteriKarari ?? virDurumu(v)) : null,
      acikDof ? `Termin ${trd(acikDof.termin)}` : o.dofler.length > 0 ? 'Kapandı' : null, kapandiMi(n) && typeof n.kapanis === 'string' ? trd(n.kapanis) : null,
    ],
  };
}

// Kapanmış uygunsuzluğun ayırdığı parçadan kırmızı kalan varsa nerede durduğu yazar.
function KirmiziKalan({ kimlik }: { kimlik: string }) {
  const q = useQuery({ queryKey: ['kalite-merkezi', 'kirmizi-kalan', kimlik], queryFn: () => api.get<KmKarantinaPartileriCevabi>(`/kalite-merkezi/ncr/${encodeURIComponent(kimlik)}/karantina-partileri`) });
  const kalan = q.data?.kalan ?? [];
  if (q.isError) return <Bant ton="uyari">Kırmızı kalan parça olup olmadığı okunamadı.</Bant>;
  return kalan.length === 0 ? null : <Bant ton="uyari">{kalan.map((s) => <span key={s}>{s} </span>)}</Bant>;
}

const dolu = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));

function VirOzeti({ v, surdur }: { v: Vir; surdur?: (() => void) | undefined }) {
  const taslak = virDurumu(v) === VIR_TASLAK;
  return (
    <Bolum baslik="Müşteri onayı" no={v.no} alt={surdur && <Dugme onClick={surdur}>Talebi sürdür</Dugme>}>
      <BilgiListesi satirlar={[
        ['Durum', taslak ? 'Gönderilmedi' : virDurumu(v)], ['İstenen', dolu(v.talep)], ...(taslak ? [] : [['Gönderildi', v.gonderim ? trd(v.gonderim) : null], ['Cevap', dolu(v.musteriKarari)],
          ['Cevaplayan', v.musteriYetkili ? `${v.musteriYetkili}, ${trd(v.musteriOnayTarihi)}` : null], ...(dolu(v.ozelSartlar) === null ? [] : [['Özel şart', dolu(v.ozelSartlar)] as const])] as const),
      ]} />
    </Bolum>
  );
}

// Onay geldiğinde uygunsuzlukta başka karar yazılıysa üstüne sessizce yazılmaz.
function OnaySorusu({ o, ncrYaz, soru, kalsin }: { o: Olay & { ncr: Ncr }; ncrYaz: AdimOzellikleri['ncrYaz']; soru: { v: Vir; mrb: string }; kalsin: () => void }) {
  const adim = useAdimYazimi();
  return (
    <Bolum baslik="Müşteri kararı farklı" etkin alt={<Rozet ton="uyari">Sorulur</Rozet>}>
      <p>Karar şu an {o.ncr.mrb}. Müşteri {soru.v.no} talebini onayladı. Karar {kisaKarar(soru.mrb)} olsun mu?</p>
      {adim.hata}
      <div className="tc-km-u-ayir">
        <span className="tc-km-u-sira">
          <Dugme disabled={adim.suruyor} onClick={kalsin}>Kalsın</Dugme>
          <Dugme tur="birincil" yukleniyor={adim.suruyor} onClick={() => { adim.yaz(() => ncrYaz(kararYazilmis(o.ncr, soru.v, soru.mrb))); }}>{kisaKarar(soru.mrb)} yaz</Dugme>
        </span>
      </div>
    </Bolum>
  );
}

type Form = { tur: 'ncr'; rec: Ncr } | { tur: 'vir'; rec: Vir } | { tur: 'dof'; rec: Dof | null };
type Belge = { kol: 'ncr' | 'capa' | 'vir'; kayit: Ncr | Dof | Vir; no: string };

export function KayitPenceresi({ veri, yetki, o, kapat }: { veri: KmVerisi; yetki: KmYetkisi; o: Olay; kapat: () => void }) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const { bildirimle: etiketle } = useKararEtiketi();
  const onizle = useOnizleme();
  const sorular = useKarantinaSorulari();
  const kutu = useRef<HTMLDivElement>(null);
  const [form, formYaz] = useState<Form | null>(null);
  // Tam form açılıp kaydedilince adımın yazılmamış alanları yeni kayıttan kurulur.
  const [tazele, tazeleYaz] = useState(0);
  const [kararda, karardaYaz] = useState(false);
  // Kişi kararını yazarken başkası karar verirse adım yerinde kalır; yazılan ve ret iletisi birlikte durur.
  const [yaziyor, yaziyorYaz] = useState(false);
  const [surdurulen, surdurulenYaz] = useState<string | null>(null);
  const [kalan, kalanYaz] = useState<string | null>(null);
  const [gecmis, gecmisYaz] = useState<Belge | null>(null);
  const [onay, onayYaz] = useState<'sil' | 'kapat' | null>(null);
  const [onayda, onaydaYaz] = useState(false);
  const { ncr: n } = o;
  const a = asama(o), acik = acikAsamalar(o), simdi = bugun();
  // Adım kaydedilince düğmesi kalkar; odak pencerede kalsın ki Esc ve sekme tuşu çalışsın.
  const iz = [...acik, kararda, surdurulen].join();
  const onceki = useRef(iz);
  useEffect(() => { if (onceki.current !== iz) { onceki.current = iz; if (!kutu.current?.contains(document.activeElement)) kutu.current?.focus(); } }, [iz]);

  const ncrYaz: AdimOzellikleri['ncrYaz'] = async (kayit) => {
    const sonuc = await sorular.sor(kayit.mrb, (cevap) => komut.kaydet('ncr', kayit, cevap));
    if (sonuc === null) return null;
    if (sonuc.uyari) bildir('hata', sonuc.uyari);
    if (sonuc.bilgi) bildir('tamam', sonuc.bilgi, { sure: AYIRMA_BILGISI_MS });
    etiketle(sonuc.etiketler);
    return sonuc;
  };
  const ncrKapat = async (kayit: Ncr) => {
    const sonuc = await ncrYaz({ ...kayit, durum: KAPALI });
    if (sonuc === null) { bildir('bilgi', 'Kapanış gönderilmedi.'); return; }
    bildir('tamam', `${kayit.no ?? 'Uygunsuzluk'} kapandı`);
    for (const v of o.virler.filter((x) => virDurumu(x) === CEVAP_GELDI)) {
      try {
        await komut.kaydet('vir', { ...v, durum: KAPALI });
      } catch (e) {
        bildir('hata', `Uygunsuzluk kapandı ama ${v.no ?? 'talep'} kapatılamadı: ${hataIletisi(e, 'bilinmeyen hata')} "Talebi kapat" ile tamamlayın.`);
      }
    }
  };

  const belgeler: Belge[] = [
    ...(n ? [{ kol: 'ncr' as const, kayit: n, no: n.no ?? 'Uygunsuzluk' }] : []), ...o.dofler.map((d) => ({ kol: 'capa' as const, kayit: d, no: d.no ?? 'DÖF' })), ...o.virler.map((v) => ({ kol: 'vir' as const, kayit: v, no: v.no ?? 'VIR' })),
  ];
  const rapor = (b: Belge) => {
    if (b.kol === 'ncr') onizle(`${b.no} raporu`, `NCR_${b.no}`, <NcrBelgesi veri={veri} n={b.kayit as Ncr} />);
    else if (b.kol === 'capa') onizle(`8D raporu ${b.no}`, `8D_${b.no}`, <DofBelgesi veri={veri} c={b.kayit as Dof} />);
    else onizle(`${b.no} talep formu`, `VIR_${b.no}`, <VirBelgesi veri={veri} v={b.kayit as Vir} />);
  };
  const ana = belgeler[0]!;
  // Kişi, soruyu gördüğü kaydı siler; soru dururken kayıt değişirse silme reddedilir.
  const silinecek = useRef(ana);
  const tekYazma = async (is: () => Promise<unknown>, neden: string) => {
    onaydaYaz(true);
    try { await is(); return true; } catch (e) { bildir('hata', hataIletisi(e, neden)); return false; } finally { onaydaYaz(false); onayYaz(null); }
  };
  const sil = async () => { if (await tekYazma(() => komut.sil(silinecek.current.kol as KmKoleksiyonu, silinecek.current.kayit), 'Kayıt silinemedi.')) { bildir('tamam', 'Kayıt silindi'); kapat(); } };

  const bagliVar = n !== null && o.dofler.length + o.virler.length > 0;
  const geriCekilen = o.virler.filter((v) => virDurumu(v) === 'Müşteride');
  const suren = surenIsler(o);
  const ogeler = (sor: (yap: () => void) => void): MenuOgesi[] => [
    ...belgeler.map((b) => ({ anahtar: `rapor-${b.kayit._id}`, baslik: b.kol === 'ncr' ? 'Uygunsuzluk raporu' : b.kol === 'capa' ? `8D raporu ${b.no}` : `Talep formu ${b.no}`, simge: 'printer' as const, sec: () => { rapor(b); } })),
    ...belgeler.map((b) => ({ anahtar: `gecmis-${b.kayit._id}`, baslik: `Geçmiş: ${b.no}`, simge: 'clock' as const, sec: () => { gecmisYaz(b); } })),
    ...(n && yetki.yaz && o.dofler.length === 0 ? [{ anahtar: 'dof', baslik: 'DÖF aç', simge: 'wrench' as const, sec: () => { sor(() => { formYaz({ tur: 'dof', rec: null }); }); } }] : []),
    ...(yetki.kapat ? geriCekilen.map((v) => ({
      anahtar: `geri-${v._id}`, baslik: `Talebi geri çek ${v.no ?? ''}`.trim(), simge: 'back' as const,
      sec: () => { sor(() => { void tekYazma(() => komut.kaydet('vir', { ...v, durum: VIR_TASLAK, gonderim: '' }), 'Talep geri çekilemedi.'); }); },
    })) : []),
    ...(n && !kapandiMi(n) && yetki.kapat && !kararsizMi(n) && suren.length > 0 ? [{ anahtar: 'kapat', baslik: 'Uygunsuzluğu kapat', simge: 'check' as const, sec: () => { sor(() => { onayYaz('kapat'); }); } }] : []),
    ...(yetki.silebilir(ana.kol) ? [{ anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, ...(bagliVar ? { pasif: true, pasifNedeni: 'Bağlı DÖF ya da müşteri onayı var; silinemez, kapatın.' } : {}), sec: () => { silinecek.current = ana; onayYaz('sil'); } }] : []),
  ];

  const p: AdimOzellikleri = { veri, yetki, komut, o, ncrYaz };
  const ncrAcik = n !== null && !kapandiMi(n);
  const kurulBekliyor = o.kurul?.hal === 'bekliyor';
  const taslaktan = (v: Vir) => virDurumu(v) === VIR_TASLAK;
  const etkinVir = (v: Vir): boolean => virDurumu(v) === 'Müşteride' || (taslaktan(v) && (n === null || (ncrAcik && (kararsizMi(n) || surdurulen === v._id))));
  const kararAdimi = ncrAcik && !kurulBekliyor && (kararda || yaziyor || (kararsizMi(n) && !o.virler.some(etkinVir)));
  const soru = sorulacakOnay(o);
  const soruAcik = soru !== null && n !== null && kalan !== soru.v._id && yetki.kapat && !kurulBekliyor;
  const kapanirVir = o.virler.filter((v) => virDurumu(v) === CEVAP_GELDI && !ncrAcik);
  const adimlar = (sor: (yap: () => void) => void): ReactNode => (
    <>
      {soruAcik && <OnaySorusu o={{ ...o, ncr: n }} ncrYaz={ncrYaz} soru={soru} kalsin={() => { kalanYaz(soru.v._id); }} />}
      {o.kurul && <KurulAdimi kurul={o.kurul} />}
      {kararAdimi && (
        <KararAdimi key={`karar-${String(tazele)}`} {...p} n={n} yaziyor={yaziyorYaz} talepAcildi={(id) => { karardaYaz(false); surdurulenYaz(id); }}
          {...(kararda ? { vazgec: () => { karardaYaz(false); } } : {})} />
      )}
      {o.virler.filter((v) => etkinVir(v) && !(kararda && taslaktan(v))).map((v) => (
        <MusteriAdimi key={`${v._id}-${String(tazele)}`} {...p} v={v} formuAc={() => { sor(() => { formYaz({ tur: 'vir', rec: v }); }); }}
          {...(ncrAcik && kararsizMi(n) ? { karariDegistir: () => { sor(() => { karardaYaz(true); }); } } : {})} />
      ))}
      {o.dofler.filter((d) => !kapandiMi(d)).map((d) => (
        <DofAdimi key={`${d._id}-${String(tazele)}`} {...p} d={d} formuAc={() => { sor(() => { formYaz({ tur: 'dof', rec: d }); }); }} rapor={() => { rapor({ kol: 'capa', kayit: d, no: d.no ?? 'DÖF' }); }} />
      ))}
      {ncrAcik && acik.includes('kapanis') && !kararda && !yaziyor && <KapanisAdimi {...p} n={n} ikincil={soruAcik} kapat={() => ncrKapat(n)} />}
      {kapanirVir.map((v) => <TalepKapanisi key={v._id} {...p} v={v} />)}
    </>
  );
  const parca = olayParcasi(o), adet = olayAdedi(o);
  const s = n === null ? null : serit(o, n);
  const gecikti = olayGecikti(o, simdi);
  const tedarikci = n?.tedarikci ? veri.sup.find((x) => x._id === n.tedarikci)?.ad : undefined;
  const acan = ana.kayit._iz?.acan;

  return (
    <>
      <SoruluPencere acik tur="yan" baslik={[olayNo(o), olaySorunu(o)].filter(Boolean).join(' · ')} kapat={kapat}
        alt={(sor) => <><Menu etiket="Kayıt işlemleri" metin="İşlemler" ogeler={ogeler(sor)} /><Dugme onClick={() => { sor(kapat); }}>Kapat</Dugme></>}>
        {(sor) => (
          <div className="tc-km-u-kart" ref={kutu} tabIndex={-1} data-ilk-odak>
            {s && <div className="tc-km-u-serit"><AsamaSeridi etiket="Kaydın aşamaları" asamalar={ADIMLAR} sira={s.sira} bilgi={s.bilgi} atlanan={s.atlanan} /></div>}
            <p className={s ? 'tc-km-u-serit-kisa' : 'tc-km-u-ayir'}>
              <Rozet ton={gecikti ? 'hata' : ASAMA_TONU[a]}>{gecikti ? 'DÖF gecikti' : ASAMA_ADI[a]}</Rozet>
              {s && a !== 'kapali' && <span className="tc-km-soluk">{s.sira + 1}. adım / {ADIMLAR.length}</span>}
            </p>
            <p className="tc-km-u-konu">
              <strong>{n?.tanim || olaySorunu(o)}</strong>
              <span className="tc-km-soluk">{[[parca.no, parca.ad].filter(Boolean).join(' '), adet === null ? null : `${String(adet).replace('.', ',')} adet`, n?.lot ? `Lot ${n.lot}` : null, dolu(n?.emir)].filter(Boolean).join(' · ')}</span>
            </p>
            {n && kapandiMi(n) && yetki.onayla && <KirmiziKalan kimlik={n._id} />}
            <div className="tc-km-u-cift">
              <div>
                {adimlar(sor)}
                {n && !kararsizMi(n) && !kararda && (
                  <Bolum baslik="Verilen karar" alt={ncrAcik && yetki.kapat && !kurulBekliyor && !yaziyor ? <Dugme simge="edit" onClick={() => { sor(() => { karardaYaz(true); }); }}>Kararı değiştir</Dugme> : null}>
                    <BilgiListesi satirlar={[['Karar', n.mrb], ['Gerekçe', dolu(n.mrbGerekce)]]} />
                  </Bolum>
                )}
                {o.virler.filter((v) => !etkinVir(v) && !kapanirVir.includes(v)).map((v) => (
                  <VirOzeti key={v._id} v={v} surdur={taslaktan(v) && ncrAcik && yetki.yaz ? () => { surdurulenYaz(v._id); } : undefined} />
                ))}
                {o.dofler.filter(kapandiMi).map((d) => (
                  <Bolum key={d._id} baslik="DÖF" no={d.no}>
                    <BilgiListesi satirlar={[['Kök neden', dolu(d.kokNeden)], ['Kalıcı önlem', dolu(d.aksiyon)], ['Etkinlik', dolu(d.etkinlik)], ['Kanıt', dolu(d.etkinlikKanit)], ['Sorumlu', dolu(d.sorumlu)], ['8D', `${String(adimSayisi(d))}/8`]]} />
                  </Bolum>
                ))}
              </div>
              <div>
                {n && (
                  <Bolum baslik="Bildirim" alt={yetki.yaz && !kilitliMi('ncr', n) ? <Dugme simge="edit" onClick={() => { sor(() => { formYaz({ tur: 'ncr', rec: n }); }); }}>Düzenle</Dugme> : null}>
                    <BilgiListesi satirlar={[
                      ['Parça', dolu([parca.no, parca.ad].filter(Boolean).join(' ') + (n.rev ? `, rev ${n.rev}` : ''))], ['Adet', adet === null ? null : String(adet).replace('.', ',')], ['Lot', dolu(n.lot)], ['İş emri', dolu(n.emir)], ['Proje', dolu(n.proje)],
                      ['Nerede bulundu', dolu(n.kaynak)], ['Ciddiyet', n.ciddiyet ? <Damga key="c" ton={ciddiyetTonu(n.ciddiyet)}>{n.ciddiyet}</Damga> : null], ...(tedarikci ? [['Tedarikçi', tedarikci] as const] : []),
                      ['Sorumlu', dolu(n.sorumlu)], ['Tarih', trd(olayGunu(o))], ['Bildiren', acan?.ad ? `${acan.ad}${acan.zaman ? `, ${zamanKisa(acan.zaman)}` : ''}` : null],
                    ]} />
                    {kapandiMi(n) && <p className="tc-km-soluk">Kayıt kapalı; değiştirilemez.</p>}
                  </Bolum>
                )}
                <div className="tc-km-u-bolum">
                  <Ekler veri={veri} yetki={yetki} kol={ana.kol} kimlik={ana.kayit._id} no={ana.no} parcaNo={parca.no} />
                  {n && <KaydaBagliFormlar sayfadaKal baglam={{ tur: 'ncr', kimlik: n._id, ad: n.no?.trim() || 'Uygunsuzluk' }} />}
                </div>
              </div>
            </div>
          </div>
        )}
      </SoruluPencere>
      {sorular.pencere}
      {form?.tur === 'ncr' && <NcrFormu veri={veri} yetki={yetki} rec={form.rec} kapat={() => { formYaz(null); tazeleYaz((x) => x + 1); }} />}
      {form?.tur === 'vir' && <VirFormu veri={veri} yetki={yetki} rec={form.rec} kapat={() => { formYaz(null); tazeleYaz((x) => x + 1); }} />}
      {form?.tur === 'dof' && <DofFormu veri={veri} yetki={yetki} rec={form.rec} {...(form.rec === null && n ? { on: dofOnDegerleri(n) } : {})} kapat={() => { formYaz(null); tazeleYaz((x) => x + 1); }} />}
      {gecmis && <GecmisPenceresi kol={gecmis.kol} kimlik={gecmis.kayit._id} kapat={() => { gecmisYaz(null); }} />}
      <OnayPenceresi acik={onay === 'sil'} baslik="Kaydı sil" tehlikeli onayMetni="Sil" yukleniyor={onayda} onayla={() => { void sil(); }} vazgec={() => { onayYaz(null); }}>
        <p><b>{ana.no}</b> kalıcı olarak silinecek.</p>
      </OnayPenceresi>
      <OnayPenceresi acik={onay === 'kapat'} baslik="Uygunsuzluk kapatılsın mı?" onayMetni="Uygunsuzluğu kapat" yukleniyor={onayda} onayla={() => { if (n) { onayYaz(null); void tekYazma(() => ncrKapat(n), 'Uygunsuzluk kapatılamadı.'); } }} vazgec={() => { onayYaz(null); }}>
        <p>{suren.join(', ')}. Bunlar açık kalır, uygunsuzluk kapanır ve değiştirilemez.</p>
      </OnayPenceresi>
    </>
  );
}
