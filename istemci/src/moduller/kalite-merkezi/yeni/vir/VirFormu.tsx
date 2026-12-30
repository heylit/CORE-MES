import { Secim } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useStudyoParcasi } from '../../studyo/veri.ts';
import { AcikKayit, type AcikKayitDegeri } from '../AcikKayit.tsx';
import { AdimliForm, type FormVerisi, type KmAdim, type KmAlan } from '../AdimliForm.tsx';
import { Ekler } from '../Ekler.tsx';
import { Damga } from '../KayitListesi.tsx';
import { bugun } from '../kurallar.ts';
import { trd } from '../bicim.ts';
import type { Vir, VirOlcumu } from '../tipler.ts';
import { siradakiNo, useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { VirBelgesi } from './VirBelgesi.tsx';
import {
  durumTonu, gonderilmisIcerikDegisti, ncrKarari, olcuMetni, sapma, sapmaMetni, VIR_DURUMLARI, VIR_KARARLARI, VIR_TALEPLERI, VIR_TASLAK, virSorunlari, yetkiGerekir,
} from './vir-kurallari.ts';
import './vir.css';

export function virAlanlari(veri: KmVerisi, yetki: KmYetkisi, rec: Vir | null): KmAlan[] {
  // Gönderme, müşteri kararı ve kapanış kalite mühendisinindir (onay işlemi): yetkisi olmayana bu seçenekler gösterilmez.
  const durumlar = yetki.kapat ? VIR_DURUMLARI : VIR_DURUMLARI.filter((d) => d === VIR_TASLAK || d === rec?.durum);
  const kararlar = yetki.kapat ? VIR_KARARLARI : VIR_KARARLARI.filter((k) => k === rec?.musteriKarari);
  const tamir = (d: FormVerisi) => d.talep === 'Tamir';
  const dofsuz = (d: FormVerisi) => !d.dofRef;
  return [
    { k: 'no', etiket: 'VIR no', zorunlu: true, varsayilan: () => siradakiNo(veri.vir, 'VIR') },
    { k: 'tarih', etiket: 'Talep tarihi', tur: 'tarih', zorunlu: true, varsayilan: bugun },
    { k: 'ncrRef', etiket: 'İlişkili NCR', tur: 'secim', zorunlu: true, secenekler: [['', '—'], ...veri.ncr.map((n) => [n._id, `${n.no ?? ''} ${n.parcaNo ?? ''}`] as const)] },
    { k: 'po', etiket: 'Müşteri sipariş no (PO)' },
    { k: 'proje', etiket: 'Proje / program kodu' },
    { k: 'parcaNo', etiket: 'Parça no', zorunlu: true, liste: 'parca' },
    { k: 'parcaAdi', etiket: 'Parça adı' },
    { k: 'rev', etiket: 'Teknik resim revizyonu', ipucu: 'Resim ve modellerdeki güncel revizyon balon seçilince gelir.' },
    { k: 'hazirlayan', etiket: 'Hazırlayan', liste: 'kisi', zorunlu: true },
    { k: 'iletisim', etiket: 'İletişim (e-posta, telefon)', genis: 'yarim' },
    { k: 'siparisAdet', etiket: 'Toplam sipariş adedi', tur: 'sayi', enAz: 0 },
    { k: 'etkilenen', etiket: 'Uygunsuz (etkilenen) adet', tur: 'sayi', enAz: 0, zorunlu: true },
    { k: 'lot', etiket: 'Lot / parti no' },
    { k: 'heat', etiket: 'Hammadde döküm (heat) no', ipucu: 'Malzeme sertifikasındaki döküm numarası.' },
    { k: 'seriler', etiket: 'Seri numaraları (S/N)', genis: 'tam', ipucu: 'Virgülle ayırın; ölçüm tablosundaki seri numaraları da buradan gelir.' },
    { k: 'karantina', etiket: 'Parça durumu', tur: 'evet', evetMetni: 'Etkilenen parçalar karantinada; onay gelmeden işlem ve sevk yok', genis: 'tam' },
    { k: 'referans', etiket: 'Referans (balon, görünüş/bölge, şartname maddesi)', genis: 'yarim' },
    { k: 'tespit', etiket: 'Tespit aşaması (operasyon)', genis: 'yarim' },
    { k: 'nominal', etiket: 'Olması gereken (nominal ve tolerans)', genis: 'yarim', yerTutucu: 'ORN: Ø25,000 ±0,015 mm' },
    { k: 'alt', etiket: 'Alt sınır', yerTutucu: '24,985' },
    { k: 'ust', etiket: 'Üst sınır', yerTutucu: '25,015' },
    { k: 'birim', etiket: 'Birim', varsayilan: 'mm', yerTutucu: 'mm' },
    { k: 'talep', etiket: 'Talep edilen karar', tur: 'secim', zorunlu: true, secenekler: VIR_TALEPLERI, varsayilan: VIR_TALEPLERI[0] },
    { k: 'tamirAdimlari', etiket: 'Tamir prosedürü (adım adım)', tur: 'cokSatir', genis: 'tam', gorunur: tamir },
    { k: 'gerekce', etiket: 'Teknik gerekçe: sapma montajı, sızdırmazlığı, mukavemeti ya da görünümü neden etkilemiyor', tur: 'cokSatir', genis: 'tam' },
    { k: 'dofRef', etiket: 'Bağlı DÖF / 8D', tur: 'secim', genis: 'yarim', secenekler: [['', '— (DÖF yok)'], ...veri.capa.map((c) => [c._id, `${c.no ?? ''} ${c.baslik ?? ''}`] as const)] },
    { k: 'anlikOnlem', etiket: 'Anlık önlem (containment)', tur: 'cokSatir', genis: 'tam', ipucu: 'Aynı lottaki diğer parçalar kontrol edildi mi, sağlamlar ayrıldı mı?' },
    { k: 'kokNeden', etiket: 'Kök neden', tur: 'cokSatir', genis: 'tam', gorunur: dofsuz },
    { k: 'kaliciOnlem', etiket: 'Kalıcı önleyici aksiyon', tur: 'cokSatir', genis: 'tam', gorunur: dofsuz },
    { k: 'onlemTermini', etiket: 'Tamamlanma tarihi', tur: 'tarih', gorunur: dofsuz },
    { k: 'durum', etiket: 'Durum', tur: 'secim', secenekler: durumlar, varsayilan: VIR_TASLAK },
    { k: 'musteriKarari', etiket: 'Müşteri kararı', tur: 'secim', genis: 'yarim', secenekler: [['', 'Karar bekleniyor'], ...kararlar] },
    { k: 'ozelSartlar', etiket: 'Müşterinin özel şartları', tur: 'cokSatir', genis: 'tam', yerTutucu: 'ORN: sevk kutusuna VIR no yazılacak' },
    { k: 'musteriYetkili', etiket: 'Müşteri yetkilisi' },
    { k: 'musteriUnvan', etiket: 'Unvanı' },
    { k: 'musteriOnayTarihi', etiket: 'Onay tarihi', tur: 'tarih' },
  ];
}

// Resim ve modellerdeki güncel revizyonun balonlarından seçim: nominal, sınırlar ve revizyon forma gelir.
function BalonSecici({ veri, parcaNo, degistir }: { veri: KmVerisi; parcaNo: string; degistir: (alan: string, deger: unknown) => void }) {
  const malzemeNo = veri.parca.find((p) => p.parcaNo === parcaNo)?.malzemeNo ?? null;
  const parca = useStudyoParcasi(malzemeNo);
  const resim = parca.data?.resimler.find((r) => r.tur === 'resim' && r.aktif && !r.eski);
  if (!parcaNo || malzemeNo === null) return <p className="tc-km-vir-not">Parça Resim ve modellerde bağlı değil; referansı ve sınırları elle yazın.</p>;
  if (!resim || !resim.balonlar.length) return <p className="tc-km-vir-not">{parca.isLoading ? 'Resim okunuyor…' : 'Bu parçanın güncel resminde balon yok; referansı elle yazın.'}</p>;
  const sec = (id: string) => {
    const b = resim.balonlar.find((x) => String(x.id) === id);
    if (!b) return;
    degistir('referans', `Balon ${b.no}${b.sayfa ? ` · sayfa ${b.sayfa}` : ''}`);
    degistir('nominal', [b.nominal, b.tolerans].filter(Boolean).join(' '));
    if (b.alt !== null && b.ust !== null) { degistir('alt', olcuMetni(b.alt)); degistir('ust', olcuMetni(b.ust)); }
    if (resim.revizyon) degistir('rev', resim.revizyon);
  };
  return (
    <div className="tc-km-vir-balon">
      <Secim etiket={`Resimden balon seç (rev ${resim.revizyon ?? '—'})`} value="" onChange={(o) => sec(o.target.value)} bosSecenek="Balon seçin"
        secenekler={resim.balonlar.map((b) => ({ deger: String(b.id), baslik: `${b.no} · ${b.nominal}${b.tolerans ? ` ${b.tolerans}` : ''}${b.kritik ? ' · kritik' : ''}` }))} />
    </div>
  );
}

// Seri no başına ölçüm; sapma alt ve üst sınırdan hesaplanır.
function OlcumTablosu({ d, degistir, yaz }: { d: FormVerisi; degistir: (alan: string, deger: unknown) => void; yaz: boolean }) {
  const satirlar: VirOlcumu[] = Array.isArray(d.olcumler) ? (d.olcumler as VirOlcumu[]) : [];
  const yeni = (l: VirOlcumu[]) => degistir('olcumler', l);
  const seriden = () => {
    const seriler = String(d.seriler ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    const var_ = new Set(satirlar.map((s) => s.seri));
    yeni([...satirlar, ...seriler.filter((s) => !var_.has(s)).map((seri) => ({ seri, olcum: '' }))]);
  };
  return (
    <div className="tc-km-vir-olcum">
      <div className="tc-km-tablo-kap">
        <table className="tc-km-tablo">
          <thead><tr><th>Seri no</th><th>Ölçülen</th><th>Sapma</th><th aria-label="İşlem" /></tr></thead>
          <tbody>
            {satirlar.map((s, i) => {
              const sp = sapma(s.olcum, d.alt, d.ust);
              return (
                <tr key={i}>
                  <td><input className="tc-alan-kutu" size={8} aria-label={`Seri no ${i + 1}`} placeholder="Seri no" value={s.seri ?? ''} disabled={!yaz}
                    onChange={(o) => yeni(satirlar.map((x, j) => (j === i ? { ...x, seri: o.target.value } : x)))} /></td>
                  <td><input className="tc-alan-kutu mono" size={8} inputMode="decimal" aria-label={`Ölçülen ${i + 1}`} placeholder="Ölçülen" value={String(s.olcum ?? '')} disabled={!yaz}
                    onChange={(o) => yeni(satirlar.map((x, j) => (j === i ? { ...x, olcum: o.target.value } : x)))} /></td>
                  <td className={`mono${sp ? ' tc-km-vir-disari' : ''}`}>{sapmaMetni(sp, typeof d.birim === 'string' ? d.birim : undefined)}</td>
                  <td>{yaz && <Dugme simge="trash" aria-label="Satırı sil" onClick={() => yeni(satirlar.filter((_, j) => j !== i))} />}</td>
                </tr>
              );
            })}
            {!satirlar.length && <tr><td colSpan={4}>Henüz ölçüm yok.</td></tr>}
          </tbody>
        </table>
      </div>
      {yaz && (
        <div className="tc-km3-eylemler">
          <Dugme simge="plus" onClick={() => yeni([...satirlar, { seri: '', olcum: '' }])}>Ölçüm ekle</Dugme>
          <Dugme simge="list" disabled={!String(d.seriler ?? '').trim()} onClick={seriden}>Serilerden satır aç</Dugme>
        </div>
      )}
    </div>
  );
}

interface Ozellikler {
  veri: KmVerisi;
  yetki: KmYetkisi;
  rec: Vir | null;
  on?: Record<string, unknown>;
  kapat: () => void;
}

// VIR (4024 a, A düzeni): yedi adım; ürün bilgisi NCR'den, sınırlar resim balonundan, kök neden bağlı DÖF'ten gelir. Müşteri kararı
// işlenince bağlı NCR'nin MRB kararı ve onay referansı yazılır.
export function VirFormu(p: Ozellikler) {
  return <AcikKayit veri={p.veri} kol="vir" acilan={p.rec}>{(a) => <VirIcerigi {...p} acik={a} />}</AcikKayit>;
}

function VirIcerigi({ veri, yetki, acik, on, kapat }: Omit<Ozellikler, 'rec'> & { acik: AcikKayitDegeri<Vir> }) {
  const komut = useKmKomutu(yetki.rol);
  const { bildir } = useBildirim();
  const { kayit: rec, kimlik: rid } = acik;

  const adimlar: KmAdim[] = [
    { baslik: 'Kimlik', alanlar: ['no', 'tarih', 'ncrRef', 'po', 'proje', 'parcaNo', 'parcaAdi', 'rev', 'hazirlayan', 'iletisim'], ipucu: 'NCR\'den açıldıysa parça ve proje bilgisi doludur.' },
    { baslik: 'Miktar ve izlenebilirlik', alanlar: ['siparisAdet', 'etkilenen', 'lot', 'heat', 'seriler', 'karantina'] },
    {
      baslik: 'Uygunsuzluk', alanlar: ['referans', 'tespit', 'nominal', 'alt', 'ust', 'birim'], ipucu: 'Olması gereken ve mevcut durum net ve sayısal olmalı.',
      icerik: (d, degistir) => (
        <>
          <BalonSecici veri={veri} parcaNo={String(d.parcaNo ?? '')} degistir={degistir} />
          <OlcumTablosu d={d} degistir={degistir} yaz={yetki.yaz} />
        </>
      ),
    },
    { baslik: 'Önerilen karar', alanlar: ['talep', 'tamirAdimlari', 'gerekce'] },
    {
      baslik: 'Kök neden ve DÖF', alanlar: ['dofRef', 'anlikOnlem', 'kokNeden', 'kaliciOnlem', 'onlemTermini'],
      ipucu: 'DÖF bağlıysa kök neden ve kalıcı aksiyon oradan okunur; burada yeniden yazılmaz.',
      icerik: (d) => {
        const c = d.dofRef ? veri.capa.find((x) => x._id === d.dofRef) : undefined;
        if (!c) return null;
        return (
          <dl className="tc-km-vir-dof">
            <dt>Kök neden</dt><dd>{c.kokNeden || '—'}</dd>
            <dt>Kalıcı aksiyon</dt><dd>{c.aksiyon || '—'}</dd>
            <dt>Termin</dt><dd>{trd(c.termin)}</dd>
          </dl>
        );
      },
    },
    {
      baslik: 'Ekler', ipucu: 'Balonlu resim kesiti, CMM raporu, fotoğraflar, gerekirse malzeme sertifikası (EN 10204 3.1). Müşterinin imzalı dönüşü de buraya.',
      icerik: (d) => <Ekler veri={veri} yetki={yetki} kol="vir" kimlik={rid} no={String(d.no ?? rec?.no ?? '')} parcaNo={String(d.parcaNo ?? '')} />,
    },
    {
      baslik: 'Müşteri kararı', alanlar: ['durum', 'musteriKarari', 'ozelSartlar', 'musteriYetkili', 'musteriUnvan', 'musteriOnayTarihi'],
      ipucu: 'Müşteri sisteme girmez: imzalı dönüşü onay yetkisi olan işler, imzalı belgeyi Ekler adımına yükler. Gönderilmiş VIR\'in içeriği değişmez; değiştirmek için Taslak\'a alın.',
    },
  ];

  const kaydet = async (d: FormVerisi) => {
    const kayit = { ...(rec ?? {}), ...d, _id: rid } as Vir;
    if (yetkiGerekir(kayit, rec) && !yetki.kapat) { bildir('hata', 'Müşteriye gönderme ve müşteri kararı kalite mühendisi yetkisi ister.'); return false; }
    if (gonderilmisIcerikDegisti(kayit, rec)) { bildir('hata', 'Müşteriye gönderilmiş VIR\'in içeriği değişmez; değiştirmek için önce durumu Taslak yapın.'); return false; }
    const sorun = virSorunlari(kayit)[0];
    if (sorun) { bildir('hata', `${sorun.metin}.`); return false; }
    if (kayit.durum === 'Müşteride' && !kayit.gonderim) kayit.gonderim = bugun();
    const { surum } = await komut.kaydet('vir', kayit);
    const n = kayit.ncrRef ? veri.ncr.find((x) => x._id === kayit.ncrRef) : undefined;
    const ncr = ncrKarari(n, kayit);
    if (ncr) {
      // VIR ile NCR iki ayrı kayıttır: NCR yazılamazsa VIR yine kaydedilmiştir; VIR'i yeniden kaydetmek NCR'yi tamamlar.
      try {
        await komut.kaydet('ncr', ncr);
        bildir('tamam', `${n?.no ?? 'NCR'} MRB kararı yazıldı: ${ncr.mrb ?? ''}`);
      } catch (e) {
        bildir('hata', `VIR kaydedildi ama ${n?.no ?? 'NCR'} MRB kararı yazılamadı (${hataIletisi(e, 'bilinmeyen hata')}). VIR'i yeniden kaydedin.`);
        acik.al({ ...kayit, _surum: surum });
        return false;
      }
    } else if (n && kayit.musteriKarari && kayit.musteriKarari !== rec?.musteriKarari) {
      bildir('hata', `${n.no ?? 'NCR'} kapalı ya da başka MRB kararı taşıyor; NCR kararını elle kontrol edin.`);
    }
    bildir('tamam', acik.yeniAcildi ? 'VIR kaydedildi' : 'VIR güncellendi');
    kapat();
    return true;
  };

  return (
    <AdimliForm
      baslik={rec ? `${rec.no ?? ''} düzenle` : 'VIR hazırla'}
      alanlar={virAlanlari(veri, yetki, rec)}
      ilk={rec ?? (on ? { ...on } : null)}
      adimlar={adimlar}
      kaydet={kaydet}
      denetle={(d) => virSorunlari(d as Partial<Vir>)}
      sonuc={(d) => <p>Durum: <Damga ton={durumTonu(String(d.durum || VIR_TASLAK))}>{String(d.durum || VIR_TASLAK)}</Damga></p>}
      onizleme={(d) => <VirBelgesi veri={veri} v={{ ...d, _id: rid } as Partial<Vir>} />}
      gecmis={rec ? { kol: 'vir', kimlik: rec._id } : null}
      taslak="vir"
      kapat={kapat}
      yenile={acik.yenile}
    />
  );
}
