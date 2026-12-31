import { useState } from 'react';
import { lotParcasiGelmediIletisi } from '#paylasilan/kontrol-lotu-bolme.ts';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirPartisi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KontrolLotu, KontrolLotuKararGovdesi, KontrolLotuKarari } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import { Bant, CokSatir, DurumKutusu, Dugme, Girdi, OnayPenceresi, Rozet, Tablo, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { sayiMetni, trd } from '../bicim.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import type { KmYetkisi } from '../yetki.ts';
import { partiAdi } from './emir-metinleri.ts';
import { adetOku, asanSiniflar, etkinParti, kabulOnerisi, LOT_ENGELI, retNcrDegerleri, retSonrasiAyrilmadi } from './lot-karari.ts';
import { useKontrolLotlari, useLotKarariVer } from './emir-veri.ts';

type Sinif = NonNullable<KmEmirPartisi['siniflar']>[number];
const numuneYazisi = (s: Sinif): string => (s.n === null ? 'İstenmedi' : sayiMetni(s.n));
// Kişinin yazdığı metin yanındaki cümleye karışmasın.
const cumle = (metin: string | null): string | null => { const m = metin?.trim() ?? ''; return m === '' ? null : /[.!?]$/.test(m) ? m : `${m}.`; };
interface Ortak { emir: KmEmirKalitesi; adim: KmEmirAdimi }

function etkiler({ emir, adim }: Ortak, adet: number): { kabul: string; ret: string } {
  const sonraki = emir.adimlar[emir.adimlar.findIndex((a) => a.isEmriId === adim.isEmriId) + 1];
  return {
    kabul: `${sayiMetni(adet)} parça OP ${String(adim.opNo)}'da sağlam sayılır${sonraki ? `, OP ${String(sonraki.opNo)} ${sonraki.ad} için hazır olur` : ', stoğa ve sevke açılır'}.`,
    ret: `${sayiMetni(adet)} parça stokta kırmızı olur; ayıklanıp yeniden sunulana kadar ilerlemez ve sevk edilmez.`,
  };
}

// Verilmiş kararlar, eskiden yeniye. Karar değişmez: yanlış verilen karar uygunsuzluk kaydıyla düzeltilir.
function VerilenKararlar({ emir, kararlar, parti, uygunsuzlukAc }: { emir: KmEmirKalitesi; kararlar: readonly KontrolLotuKarari[]; parti: KmEmirPartisi; uygunsuzlukAc: ((k: KontrolLotuKarari) => void) | null }) {
  return kararlar.map((k, i) => {
    const son = i === kararlar.length - 1, tarih = parti.karar?.no === k.no ? trd(parti.karar.tarih) : null;
    return (
      <Bant key={k.no} ton={k.karar === 'Kabul' ? 'tamam' : 'hata'} rol="note" baslik={`${k.karar === 'Kabul' ? 'Lot kabul edildi' : 'Lot reddedildi'} · ${k.no}`}
        eylem={son && uygunsuzlukAc ? <Dugme simge="alert" onClick={() => { uygunsuzlukAc(k); }}>Uygunsuzluk aç</Dugme> : undefined}>
        {[
          k.karar === 'Ret' && k.redde !== null && Number(k.redde) > 0 ? `${k.redde} parça stokta kırmızıya geçti.` : null,
          k.serbest !== null && Number(k.serbest) > 0 ? `${k.serbest} parçanın kırmızısı kalktı.` : null,
          cumle(k.not), cumle(k.uyari), cumle([k.kisi, tarih].filter(Boolean).join(', ')),
          son && emir.kilit === null ? 'Karar değişmez; yanlışsa uygunsuzluk açın.' : null,
        ].filter(Boolean).join(' ')}
      </Bant>
    );
  });
}

function KararFormu({ emir, adim, parti, lot }: Ortak & { parti: KmEmirPartisi; lot: KontrolLotu }) {
  const { bildir } = useBildirim();
  const ver = useLotKarariVer(emir.id, adim.isEmriId);
  const siniflar = parti.siniflar!;
  const [metin, metinYaz] = useState<Partial<Record<Sinif['sinif'], string>>>({});
  const [adetMetni, adetMetniYaz] = useState('');
  const [not, notYaz] = useState('');
  const [sor, sorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);

  const adet = lot.sunum?.adet ?? lot.adet, sayilacak = Math.min(lot.kalan, adet);
  // Ölçülmesi istenmeyen sınıfta boş alan sıfır değildir: sayı yazılmadıkça karara ve kayda boş geçer.
  const bulunan = siniflar.map((s) => { const yazi = metin[s.sinif] ?? '', bos = s.bulunan === null && yazi.trim() === '', yazilan = bos ? null : adetOku(yazi, s.bulunan ?? 0, adet); return { ...s, yazilan, okunmadi: !bos && yazilan === null }; });
  const azalan = bulunan.filter((s) => s.yazilan !== null && s.yazilan < (s.bulunan ?? 0)), okunmayan = bulunan.some((s) => s.okunmadi);
  const asan = asanSiniflar(bulunan.map((s) => ({ ...s, bulunan: s.yazilan ?? s.bulunan })));
  const ret = asan.length > 0, ayrilmadi = lot.sunum !== null && retSonrasiAyrilmadi(lot.sunum);
  const oneri = kabulOnerisi(sayilacak, bulunan.reduce((t, s) => t + (s.yazilan ?? 0), 0), lot.sunum === null ? lot.ayrilan : 0);
  const kabulAdedi = adetOku(adetMetni, oneri, sayilacak);
  const engel = lot.gelmeyen > 0 ? 'Karar, lotun bütün parçası gelince verilir.'
    : !okunmayan && bulunan.every((s) => s.yazilan === null) ? 'En az bir sınıfta bulunan sayısını yazın.'
    : okunmayan ? 'Bulunan sayısı lot adedini aşamaz ve tam sayı olmalıdır.'
    : azalan.length > 0 ? `${azalan.map((s) => s.sinif).join(', ')} sınıfında ölçümde bulunandan azı yazılamaz.`
    : ret && not.trim() === '' ? 'Ret için gerekçe yazın.'
    : !ret && kabulAdedi === null ? `Kabul edilen adet en çok ${sayiMetni(sayilacak)} olabilir.` : null;
  const { kabul: kabulYazisi, ret: retYazisi } = etkiler({ emir, adim }, ret ? adet : kabulAdedi ?? oneri);

  const kaydet = async () => {
    const sayi = (s: Sinif['sinif']) => bulunan.find((b) => b.sinif === s)?.yazilan ?? null;
    const govde: KontrolLotuKararGovdesi = {
      parti: lot.parti, karar: ret ? 'ret' : 'kabul', bulunan: { Kritik: sayi('Kritik'), Majör: sayi('Majör'), Minör: sayi('Minör') }, not: not.trim() || null,
      lotAdedi: adet, onceki: lot.sunum?.onceki ?? null, kabulAdedi: ret ? 0 : kabulAdedi ?? 0,
    };
    try {
      const c = await ver.mutateAsync(govde);
      sorYaz(false);
      bildir(c.karar.karar === 'Kabul' ? 'tamam' : 'uyari', c.karar.karar === 'Kabul' ? `${c.karar.no}: lot kabul edildi, ${sayiMetni(c.sayilan)} parça sağlam sayıldı.` : `${c.karar.no}: lot reddedildi.`);
    } catch (h) { sorYaz(false); hataYaz(hataIletisi(h, 'Bağlantı kurulamadı.')); }
  };
  return (
    <>
      {lot.gelmeyen > 0 && <Bant ton="uyari" rol="note" baslik="Lotun parçası tamamlanmadı">{lotParcasiGelmediIletisi(lot.gelmeyen)} Gelen parçayı ölçebilirsiniz.</Bant>}
      <div className="km-ek-sinir"><Tablo etiket="Kontrol lotunun kabul sınırı" sabitSira sikisik satirlar={bulunan} satirAnahtari={(s) => s.sinif} sutunlar={[
        { anahtar: 'sinif', baslik: 'Sınıf', hucre: (s) => s.sinif },
        { anahtar: 'n', baslik: 'Ölçülecek', hizala: 'sag', hucre: numuneYazisi },
        { anahtar: 'ac', baslik: 'Kabul sınırı', hizala: 'sag', hucre: (s) => sayiMetni(s.ac) },
        { anahtar: 'bulunan', baslik: 'Bulunan', hizala: 'sag', hucre: (s) => (
          <span className="km-ek-h">
            {(s.yazilan ?? 0) > s.ac && <Rozet ton="hata">Sınırı aştı</Rozet>}
            <input className="km-ek-girdi" inputMode="numeric" autoComplete="off" aria-label={`${s.sinif} sınıfında bulunan kusurlu parça`} aria-invalid={s.okunmadi || azalan.includes(s) ? true : undefined}
              value={metin[s.sinif] ?? String(s.bulunan ?? '')} onChange={(o) => { metinYaz((m) => ({ ...m, [s.sinif]: o.target.value })); hataYaz(null); }} />
          </span>
        ) },
      ]} /></div>
      <p className="km-ek-soluk">Bulunan, ölçümden gelir. Ölçüde çıkmayan kusur (çizik, çapak) varsa sayıyı artırın.</p>
      {lot.gelmeyen === 0 && parti.olculecek > 0 && <Bant ton="uyari" rol="note" baslik={`${sayiMetni(parti.olculecek)} parça daha ölçülmedi`}>Karar ölçülen parçalarla verilir; eksik parçaları ölçerseniz sonuç değişebilir.</Bant>}
      {lot.gelmeyen === 0 && <dl className="km-ek-etki">{ret ? <div><dt>Reddedilirse</dt><dd>{retYazisi}</dd></div> : <div><dt>Kabul edilirse</dt><dd>{sayilacak > 0 ? kabulYazisi : adim.durum === 'tamam' ? 'Operasyon bitti, parça sayılmaz; yalnız karar yazılır.' : 'Lotun parçası adımda zaten sayılmış; yalnız karar yazılır.'}</dd></div>}</dl>}
      <div className="km-ek-karar-alan">
        {!ret && sayilacak > 0 && <Girdi etiket="Kabul edilen parça" type="text" inputMode="numeric" value={adetMetni === '' ? String(oneri) : adetMetni} ipucu={oneri < sayilacak ? 'Bulunan kusurlu düşüldü; kusurluyu terminalde ayırın.' : undefined} onChange={(o) => { adetMetniYaz(o.target.value); hataYaz(null); }} />}
        <CokSatir etiket={ret ? 'Ret gerekçesi' : 'Not'} rows={2} maxLength={500} value={not} required={ret} onChange={(o) => { notYaz(o.target.value); hataYaz(null); }} />
      </div>
      {hata !== null && <Bant ton="hata" rol="alert" baslik="Karar kaydedilmedi">{hata}</Bant>}
      <div className="km-ek-eylem">
        <span className="km-ek-soluk" role="status">{engel ?? (ret ? `${asan.map((s) => s.sinif).join(', ')} kabul sınırını aştı; lot reddedilir.` : 'Sınır aşılmadı; lot kabul edilebilir.')}</span>
        <Dugme tur={ret ? 'tehlike' : 'birincil'} simge={ret ? 'x' : 'check'} disabled={engel !== null || ver.isPending} onClick={() => { sorYaz(true); }}>{ret ? 'Lotu reddet' : 'Lotu kabul et'}</Dugme>
      </div>
      <OnayPenceresi acik={sor} baslik={ret ? 'Lotu reddet' : 'Lotu kabul et'} onayMetni={ret ? 'Reddet' : 'Kabul et'} tehlikeli={ret} yukleniyor={ver.isPending} onayla={() => { void kaydet(); }} vazgec={() => { sorYaz(false); }}>
        <p>{ret ? retYazisi : sayilacak === 0 ? 'Yalnız lotun kararı yazılır.' : kabulYazisi}{parti.olculecek > 0 ? ` ${sayiMetni(parti.olculecek)} numune ölçülmeden karar veriyorsunuz.` : ''}{ayrilmadi && !ret ? ' Retten sonra lottan parça ayrılmadı.' : ''} Karar sonradan değişmez.</p>
      </OnayPenceresi>
    </>
  );
}

// Reddedilen lotun formu kendiliğinden açılmaz: kusurlu ayrılmadan sevke açılması bilerek yapılan ayrı bir adımdır.
function YenidenSunum({ sunum, ac }: { sunum: NonNullable<KontrolLotu['sunum']>; ac: (() => void) | null }) {
  const adet = sayiMetni(sunum.adet), ayrilmadi = retSonrasiAyrilmadi(sunum);
  return (
    <Bant ton={ayrilmadi ? 'uyari' : 'bilgi'} rol="note" baslik={ayrilmadi ? 'Retten sonra parça ayrılmadı' : `Yeniden karara sunulacak: ${adet} parça`}
      eylem={ac === null ? undefined : <Dugme simge="rotate" onClick={ac}>{ayrilmadi ? 'Ayrılmadan yeniden karar ver' : 'Ayıklandı, yeniden karar ver'}</Dugme>}>
      {ayrilmadi ? `Kusurluyu Üretim Terminali'nde ayırın; ayrılmadan karar verilirse ${adet} parçanın hepsi yeniden karara girer.` : `${sunum.retAdedi === null ? '' : 'Kusurlu parçalar düşüldü. '}Numune baştan ölçülür.`}
    </Bant>
  );
}

// Kontrol lotunun ne olduğu ve kararının neyi değiştirdiği karardan önce yazar. Karar buradan ya da Üretim Terminali'nden verilir; ikisi aynı kayıttır.
export function LotKarari({ emir, adim, parti: p, yetki, git }: Ortak & { parti: KmEmirPartisi; yetki: KmYetkisi; git: EkranOzellikleri['git'] }) {
  const terminal = useYetki().var('arkon.kalite');
  const lotlar = useKontrolLotlari(emir.id, adim.isEmriId);
  const parti = etkinParti(p), lot = lotlar.data?.lotlar.find((l) => l.parti === p.no);
  const acik = lot !== undefined && lot.engel === null && lot.kararlar.at(-1)?.karar !== 'Kabul';
  // Açılan form, kişinin gördüğü ret ve adet içindir: lot değişirse kapanır.
  const [acilan, acilanYaz] = useState<string | null>(null);
  const tur = lot ? `${String(lot.parti)}-${lot.sunum === null ? '' : `${lot.sunum.onceki}-${String(lot.sunum.adet)}`}` : '';
  const formAcik = lot?.sunum === null || acilan === tur;
  const { kabul, ret } = etkiler({ emir, adim }, lot?.sunum?.adet ?? lot?.adet ?? parti.adet);
  // Karar verilmiş lotta tablo karara yazılan sayıyı gösterir: elle artırılan kusur ölçümde yoktur.
  const sonKarar = lot?.sunum === null ? lot.kararlar.at(-1) : undefined;
  const gorunen = sonKarar === undefined ? parti.siniflar : parti.siniflar?.map((s) => ({ ...s, bulunan: sonKarar.bulunan[s.sinif] })) ?? null;
  const izinli = yetki.onayla && terminal;
  const uygunsuzlukAc = yetki.yaz ? (k: KontrolLotuKarari) => { git('uygunsuzluklar', { ac: 'yeni', on: retNcrDegerleri(emir, k, k.karar === 'Ret' && k.redde !== null && Number(k.redde) > 0 ? Number(k.redde) : null) }); } : null;
  const neden = parti.siniflar === null ? 'Numune planı kurulamadığı için karar verilemez.'
    : !izinli ? `Lot kararı için ${[yetki.onayla ? null : 'kalite onayı', terminal ? null : 'terminal kalite yetkisi'].filter(Boolean).join(' ve ')} gerekir; bu hesapta yok.` : null;
  return (
    <section className="km-ek-karar" aria-label="Lot kararı">
      <h4 className="km-ek-bas">Lot kararı{p.lot !== null && <span className="km-ek-soluk">{`${partiAdi(p)}, ${sayiMetni(parti.adet)} parça`}</span>}</h4>
      {lot === undefined && p.karar !== null && <Bant ton={p.karar.sonuc === 'Kabul' ? 'tamam' : 'hata'} rol="note" baslik={`${p.karar.sonuc === 'Kabul' ? 'Lot kabul edildi' : 'Lot reddedildi'} · ${p.karar.no}`}>{[p.karar.kisi, trd(p.karar.tarih)].filter(Boolean).join(', ')}</Bant>}
      {lot && <VerilenKararlar emir={emir} kararlar={lot.kararlar} parti={p} uygunsuzlukAc={uygunsuzlukAc} />}
      {lot?.sunum && acik && <YenidenSunum sunum={lot.sunum} ac={formAcik || neden !== null ? null : () => { acilanYaz(tur); }} />}
      {lotlar.isPending ? <DurumKutusu durum="yukleniyor" /> : lotlar.isError ? <DurumKutusu durum="hata" hata={lotlar.error} yenile={() => { void lotlar.refetch(); }} />
        : acik && neden === null ? formAcik && <KararFormu key={tur} emir={emir} adim={adim} parti={parti} lot={lot} />
        : lot?.kararlar.at(-1)?.karar !== 'Kabul' && (
          <>
            {gorunen !== null && gorunen.length > 0 && (
              <div className="km-ek-sinir"><Tablo etiket="Kontrol lotunun kabul sınırı" sabitSira sikisik satirlar={gorunen} satirAnahtari={(s) => s.sinif} sutunlar={[
                { anahtar: 'sinif', baslik: 'Sınıf', hucre: (s) => s.sinif },
                { anahtar: 'n', baslik: 'Ölçülecek', hizala: 'sag', hucre: numuneYazisi },
                { anahtar: 'ac', baslik: 'Kabul sınırı', hizala: 'sag', hucre: (s) => sayiMetni(s.ac) },
                { anahtar: 'bulunan', baslik: 'Bulunan', hizala: 'sag', hucre: (s) => ((s.bulunan ?? 0) > s.ac ? <Rozet ton="hata">{sayiMetni(s.bulunan)}</Rozet> : sayiMetni(s.bulunan)) },
              ]} /></div>
            )}
            {lot?.kararlar.length === 0 && <dl className="km-ek-etki"><div><dt>Kabul edilirse</dt><dd>{kabul}</dd></div><div><dt>Reddedilirse</dt><dd>{ret}</dd></div></dl>}
            <p className="km-ek-soluk">{lot === undefined ? 'Bu lot terminalde yok; sayfayı yenileyin.' : lot.engel !== null ? LOT_ENGELI[lot.engel] : neden}</p>
          </>
        )}
    </section>
  );
}
