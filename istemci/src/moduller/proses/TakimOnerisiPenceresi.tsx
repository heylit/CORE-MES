import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KESME_MALZEME_GRUPLARI, type KesmeMalzemeGrubu } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { OnRotaTakimi } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import type { TakimGereksinimi, TakimOnerileriCevabi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { DurumKutusu, Dugme, IsaretKutusu, Pencere, Rozet, Secim, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { MALZEME_GRUBU_ADI, TAKIM_MALZEMESI_ADI } from './kesme-degeri.ts';
import type { OpSatiri } from './on-rota-taslak.ts';
import { TAKIM_ADI, talasliMi, type TipOzeti } from './on-rota.ts';
import { SEKIL_ILETISI } from './operasyon-kurali.ts';
import {
  adCeliskisi, ilerlemeBirimi, kesmeAdi, malzemeSecenegiAdi, malzemeSecenekleri, sayi, secenekler, TAKIM_NOTU_SINIRI, takimNotuKur, yeniTakimDurumu, type TakimSecenegi, type TakimUygulamasi,
} from './takim-onerisi.ts';

type Tip = TipOzeti & { id: number; ad: string };

const gerekBasligi = (g: TakimGereksinimi): string => (g.tur === 'freze' ? `En küçük iç köşe R${sayi(g.radyusMm, 2)} · freze en çok Ø${sayi(2 * g.radyusMm, 2)}` : [
  g.capMm === null ? 'Çapı okunamayan delik' : `Delik Ø${sayi(g.capMm, 3)}`, `${String(g.adet)} adet`,
  g.gecis === true ? 'geçiş' : g.gecis === false ? 'kör' : null, g.derinlikMm === null ? null : `${sayi(g.derinlikMm, 1)} mm derin`,
  g.ldOrani === null ? null : `L/D ${sayi(g.ldOrani, 1)}`, g.disAdayi === null ? null : `${g.disAdayi} diş olabilir, matkap çapını kontrol edin`,
].filter((x) => x !== null).join(' · '));
const takimYok = (g: TakimGereksinimi): string => (g.tur === 'freze' ? `Ø${sayi(2 * g.radyusMm, 2)} ya da daha küçük freze yok`
  : g.capMm === null ? 'Delik çapı bilinmediği için takım aranmadı' : `Ø${sayi(g.capMm, 3)} için matkap yok`);
const durumAdi = (t: string): string => (t === '' ? 'Girilmedi' : TAKIM_ADI[t as OnRotaTakimi]);

// Takım önerisi (4409, CAPP K5): seçilen takımlar tek operasyonun takım notuna yazılır; hiçbir satır seçili gelmez, kaydetmeden hiçbir şey
// saklanmaz. Aktarılmış ön rotada pencere yalnız gösterir (salt).
export function TakimOnerisiPenceresi({ baslik, malzemeNo, operasyonlar, tipler, salt, uygula, kapat }: {
  baslik: string; malzemeNo: number; operasyonlar: readonly OpSatiri[]; tipler: readonly Tip[]; salt: boolean;
  uygula: (u: TakimUygulamasi) => void; kapat: () => void;
}) {
  const tipi = (o: OpSatiri) => tipler.find((t) => String(t.id) === o.operasyonTipiId);
  const talasli = operasyonlar.filter((o) => o.sinif !== 'dis' && talasliMi(tipi(o), o.sinif));
  const [grup, grupYaz] = useState<KesmeMalzemeGrubu | ''>('');
  const [opK, opKYaz] = useState(talasli.length === 1 ? talasli[0]!.k : '');
  const [secili, seciliYaz] = useState<ReadonlySet<string>>(new Set());
  const [kesmeSecimi, kesmeSecimiYaz] = useState<Readonly<Record<string, string>>>({});
  const [yazim, yazimYaz] = useState<'' | 'degistir' | 'ekle'>('');
  const sorgu = useQuery({
    queryKey: anahtarlar.takimOnerileri(malzemeNo, grup),
    queryFn: () => api.get<TakimOnerileriCevabi>(`/proses/takim-onerileri?malzemeNo=${String(malzemeNo)}${grup === '' ? '' : `&malzemeGrubu=${grup}`}`),
  });
  const d = sorgu.data;
  const satirlar = secenekler(d?.gereksinimler ?? [], kesmeSecimi);
  const secilen = satirlar.filter((s) => secili.has(s.anahtar));
  const op = talasli.find((o) => o.k === opK);
  const eskiNot = op?.takimNotu.trim() ?? '';
  const not = secilen.length === 0 ? null : takimNotuKur(yazim === 'ekle' ? eskiNot : '', secilen, grup === '' ? null : grup);
  const durum = op === undefined ? '' : yeniTakimDurumu(op.takim, secilen, eskiNot !== '' && yazim === 'ekle');
  const kararVar = eskiNot === '' || yazim !== '';
  const degersiz = secilen.filter((s) => s.malzeme === null && (s.takim?.kesme.length ?? 0) > 0).map((s) => s.takim!.kod);
  const engel = secilen.length === 0 ? 'Yazılacak takımı işaretleyin.' : op === undefined ? 'Yazılacak operasyonu seçin.'
    : eskiNot !== '' && yazim === '' ? 'Bu operasyonda not var: “Şimdiki not ne olsun” alanını seçin.'
    : not === null ? `Not ${String(TAKIM_NOTU_SINIRI)} harfe sığmıyor; daha az takım seçin.` : null;
  const sec = (s: TakimSecenegi, evet: boolean) => {
    seciliYaz((x) => { const y = new Set(x); if (evet) y.add(s.anahtar); else y.delete(s.anahtar); return y; });
  };
  const sutunlar: Sutun<TakimSecenegi>[] = [
    {
      anahtar: 'takim', baslik: 'Takım', kartTamSatir: true, hucre: (s) => {
        const t = s.takim;
        if (t === null) return <span className="tc-proses-oneri-neden">{takimYok(s.gerek)}</span>;
        const ad = `${t.kod} · Ø${sayi(t.capMm)}`;
        return (
          <span className="tc-proses-benzer-parca">
            {salt ? <b>{ad}</b> : (
              <IsaretKutusu etiket={ad} aria-label={`${ad} seç`} checked={secili.has(s.anahtar)}
                onChange={(e) => { sec(s, e.target.checked); }} />
            )}
            {t.ad !== t.kod && <small>{t.ad}</small>}
            {t.farkMm !== null && t.farkMm !== 0 && <small>Delikten {sayi(Math.abs(t.farkMm), 3)} mm {t.farkMm > 0 ? 'büyük' : 'küçük'}</small>}
            {!t.grupYazili && <small>Kartında malzeme grubu yazılı değil</small>}
            {t.bilenmisOlabilir && <small>Bilenmiş olabilir, çapını ölçün</small>}
          </span>
        );
      },
    },
    {
      anahtar: 'raf', baslik: 'Rafta', kirilmaz: true,
      hucre: (s) => (s.takim === null ? null : s.takim.raf > 0 ? `${String(s.takim.raf)} adet` : <Rozet ton="uyari" gorunum="cizgi">Rafta yok</Rozet>),
    },
    {
      anahtar: 'kesme', baslik: 'Kesme değeri', kartTamSatir: true, hucre: (s) => {
        const t = s.takim;
        if (t === null) return null;
        if (t.kesme.length === 0) return <small className="tc-proses-oneri-neden">{grup === '' ? 'Malzeme grubunu seçin' : 'Kesme değeri girilmemiş'}</small>;
        const secenek = malzemeSecenekleri(t.kesme).find((m) => m.deger === kesmeSecimi[s.anahtar]);
        const celiski = s.malzeme === null ? null : adCeliskisi(t.ad, s.malzeme);
        return (
          <span className="tc-proses-benzer-parca tc-proses-takim-kesme">
            <Secim etiket="Takımın malzemesi" aria-label={`${t.kod} takımın malzemesi`} value={secenek?.deger ?? ''} bosSecenek="Seçin"
              onChange={(e) => {
                const { [s.anahtar]: _eski, ...oteki } = kesmeSecimi;
                kesmeSecimiYaz(e.target.value === '' ? oteki : { ...oteki, [s.anahtar]: e.target.value });
              }}
              secenekler={malzemeSecenekleri(t.kesme).map((m) => ({ deger: m.deger, baslik: malzemeSecenegiAdi(m) }))} />
            {s.malzeme !== null && s.kesme === null && <small>{TAKIM_MALZEMESI_ADI[s.malzeme]} takım için kesme değeri girilmemiş</small>}
            {celiski !== null && <span className="tc-proses-uyari" data-ton="uyari" role="status">Kartın adında {celiski} yazıyor; takımı kontrol edin.</span>}
            {s.kesme !== null && (
              <>
                <b>{kesmeAdi(s.kesme)}</b>
                <span>{sayi(s.kesme.vc)} m/dk · {sayi(s.kesme.ilerleme)} {ilerlemeBirimi(s.gerek)}</span>
                <small>
                  Hesap: {s.kesme.devir} dev/dk, {s.kesme.ilerlemeHizi === null ? 'kesici sayısı yazılı değil, ilerleme hızı hesaplanamadı' : `${String(s.kesme.ilerlemeHizi)} mm/dk`}
                </small>
                <small>Kaynak: {s.kesme.kaynak}</small>
              </>
            )}
          </span>
        );
      },
    },
  ];
  const gosterilmeyen = (d?.gereksinimler ?? []).reduce((t, g) => t + g.gosterilmeyen, 0);
  return (
    <Pencere acik kapat={kapat} yaziSorusu={false} baslik={`Takım önerisi · ${baslik}`} tur="yan" genis
      alt={(
        <>
          {!salt && engel !== null && d?.sekil === 'tamam' && <p className="tc-proses-alt-neden" role="status">{engel}</p>}
          <Dugme onClick={kapat}>Kapat</Dugme>
          {!salt && (
            <Dugme tur="birincil" simge="check" disabled={engel !== null}
              onClick={() => { if (op !== undefined && not !== null) { uygula({ k: op.k, opNo: op.opNo, takim: durum, takimNotu: not }); kapat(); } }}>
              Takım notuna yaz
            </Dugme>
          )}
        </>
      )}>
      <div className="tc-proses-benzer">
        <p className="tc-proses-not">
          3B modeldeki deliklere çapı uyan matkaplar ve en küçük iç köşeye giren frezeler. Kesme değerleri atölyenin Kesme değerleri tablosundandır;
          takımın malzemesini siz seçince yazılır.
        </p>
        {salt && <p className="tc-proses-uyari" data-ton="bilgi" role="status">Ön rota rotaya aktarıldı; takımlar yalnız görüntülenir.</p>}
        <div className="tc-proses-form-iki">
          <Secim etiket="İşlenen malzeme" value={grup} bosSecenek="Seçin"
            onChange={(e) => { grupYaz(e.target.value as KesmeMalzemeGrubu | ''); seciliYaz(new Set()); kesmeSecimiYaz({}); }}
            secenekler={KESME_MALZEME_GRUPLARI.map((g) => ({ deger: g, baslik: MALZEME_GRUBU_ADI[g] }))} />
          {!salt && (
            <Secim etiket="Yazılacak operasyon" value={opK} bosSecenek={talasli.length === 0 ? 'Talaşlı operasyon yok' : 'Seçin'}
              onChange={(e) => {
                // Değer kaba ya da finiş içindir; başka operasyona geçince yeniden seçilir.
                if (opK !== '') kesmeSecimiYaz({});
                opKYaz(e.target.value); yazimYaz('');
              }}
              secenekler={talasli.map((o) => ({ deger: o.k, baslik: `OP ${o.opNo} · ${tipi(o)?.ad ?? (o.tanim || 'Operasyon')}` }))} />
          )}
          {!salt && eskiNot !== '' && (
            <Secim etiket="Şimdiki not ne olsun" value={yazim} bosSecenek="Seçin" onChange={(e) => { yazimYaz(e.target.value as typeof yazim); }}
              secenekler={[{ deger: 'ekle', baslik: 'Kalsın, sonuna ekle' }, { deger: 'degistir', baslik: 'Yenisiyle değiştir' }]} />
          )}
        </div>
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : sorgu.data.sekil !== 'tamam' ? <p className="tc-proses-uyari" data-ton="uyari" role="status">{`Takım önerilemedi: ${SEKIL_ILETISI[sorgu.data.sekil]}.`}</p>
          : (
            <Tablo etiket="Takım önerisi" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar}
              grup={{ yol: (s) => [String(s.sira)], baslik: (yol) => { const g = sorgu.data.gereksinimler[Number(yol[0])]; return g === undefined ? '' : gerekBasligi(g); }, sayi: (yol) => sorgu.data.gereksinimler[Number(yol[0])]?.takimlar.length ?? 0 }}
              bosMesaj="Modelde delik ya da iç köşe yok." />
          )}
        {d?.sekil === 'tamam' && (
          <ul className="tc-proses-takim-notlar">
            {gosterilmeyen > 0 && <li>{gosterilmeyen} daha küçük ya da rafta olmayan freze gösterilmedi.</li>}
            {d.olcusuzKart > 0 && <li>{d.olcusuzKart} takım kartının sınıfı ya da çapı yazılmamış; önerilemez.</li>}
            <li>Dişli delik ayırt edilmez. Raybalanacak delikte ön delik çapını siz seçin.</li>
            <li>Tezgâhın devir sınırı ve takımın boyu bilinmez.</li>
          </ul>
        )}
        {!salt && op !== undefined && secilen.length > 0 && (
          <div className="tc-proses-sure-kontrol" role="status" aria-label="Yazılacak takım notu">
            <b>OP {op.opNo}</b>
            {kararVar && <span>Takım: {op.takim === durum ? durumAdi(durum) : `${durumAdi(op.takim)} → ${durumAdi(durum)}`}</span>}
            {kararVar && durum !== 'mevcut' && (
              <span className="tc-proses-oneri-neden">
                {secilen.some((s) => s.takim?.raf === 0) ? 'Seçilen takım rafta olmadığı için' : 'Şimdiki nottaki takımlar bilinmediği için'} “Mevcut” yazılmaz.
              </span>
            )}
            {eskiNot !== '' && <span>Şimdiki not: {eskiNot}</span>}
            {not !== null && kararVar && <span className="tc-proses-oneri-neden">Yeni not: {not}</span>}
            {degersiz.length > 0 && <span className="tc-proses-oneri-neden">Kesme değeri yazılmaz, takımın malzemesi seçilmedi: {degersiz.join(', ')}</span>}
          </div>
        )}
      </div>
    </Pencere>
  );
}
