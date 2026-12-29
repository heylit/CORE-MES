import { useState } from 'react';
import type { TalimatlarCevabi, TalimatSablonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, GitBaglantisi, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { ASAMA_ADLARI, emreGelenSablonu, girdiyeCevir, kontrolOzeti, talimatKaynagi, taslagaCevir, TALIMAT_KAYNAK_ADI, type TalimatKaynagi } from '../sartnameler/kurallar.ts';
import { useSablon, useSablonlar, useTalimatKomutu, useTalimatlar, useTalimatOzeti, useTalimatOzetleri } from '../sartnameler/veri.ts';
import { Studyo } from '../sahne/Studyo.tsx';
import { useRrYetkisi } from '../yetki.ts';
import { Bolme } from './ortak.tsx';
import { TalimatPenceresi } from './TalimatDuzenleyici.tsx';

// Rota adımının adım adım talimatı (989 a, 1193 a): panelde yayındaki sürümün özeti ve taslağın durumu; düzenleyici tam pencerede
// (prototip Duzenleyici). Talimat önce taslakta yazılır, yayınlanınca yeni sürüm olur ve bundan sonra açılan emre geçer (1194 b).
// 3846 b: yazabilen, yayında talimat yokken de stüdyoyu açar; okuyan izleyecek sahne olmadığı için düğmeyi görmez.
// 4210 A: stüdyo 3D Atölyesi > Talimat'tadır; burada yalnız oraya bağlantı (düzenlenen revizyon adrese yazılır). 3D Atölyesi'ni
// göremeyen (sayfa.geometri yok) stüdyoyu bugünkü gibi burada açar: sahne izlemesi kaybolmasın.
// 4472: kendi talimatı olmayan adımda operasyon tipinin emre gelen şablonu maddeleriyle, salt okunur görünür (emir açılırken emre bu
// maddeler kopyalanır); kopya parçaya yazılmaz, şablon değişince burada güncel hâli görünür. "Bu parçaya özelleştir" maddeleri parçanın
// taslağına kökeniyle kopyalar ve düzenleyiciyi açar; yayınlanınca parçanın kendi talimatı geçerli olur.

type Talimat = TalimatlarCevabi['surumler'][number];

// 4472: adım listesinin talimat işareti. Okuma ürün ve revizyon başına bir (yayında talimatı olan OP'ler), şablon listesi ekran başına bir;
// adım başına istek yok. Okuma bitmeden ya da fason adımda işaret yoktur (null).
export function useTalimatIsareti(urunId: number, revizyonId: number | null): (a: { opNo: number | null; opId: string }, fason: boolean) => TalimatKaynagi | null {
  const ozet = useTalimatOzeti(urunId, revizyonId);
  const sablonlar = useSablonlar();
  return (a, fason) => {
    if (fason || !sablonlar.data || (revizyonId !== null && !ozet.data)) return null;
    const kendi = a.opNo !== null && (ozet.data?.adimlar.some((x) => x.opNo === a.opNo) ?? false);
    return talimatKaynagi(kendi, emreGelenSablonu(sablonlar.data.sablonlar, Number(a.opId) || null));
  };
}

// Eksikler listesi için gösterilen bütün ürünlerin talimatı: ürün ve revizyon başına bir okuma. Okunmayan ürünün adımı eksik sayılmaz.
export function useTalimatYok(urunler: readonly { urunId: string; revizyonId: string | null }[]): (urunId: string, a: { opNo: number | null; opId: string }, fason: boolean) => boolean {
  const ozetler = useTalimatOzetleri(urunler.map((x) => ({ urunId: Number(x.urunId), revizyonId: x.revizyonId === null ? null : Number(x.revizyonId) })));
  const sablonlar = useSablonlar();
  return (urunId, a, fason) => {
    const i = urunler.findIndex((x) => x.urunId === urunId);
    const ozet = ozetler[i]?.data;
    if (fason || !sablonlar.data || i < 0 || (urunler[i]?.revizyonId !== null && !ozet)) return false;
    const kendi = a.opNo !== null && (ozet?.adimlar.some((x) => x.opNo === a.opNo) ?? false);
    return talimatKaynagi(kendi, emreGelenSablonu(sablonlar.data.sablonlar, Number(a.opId) || null)) === 'yok';
  };
}

export function TalimatIsareti({ k }: { k: TalimatKaynagi | null }) {
  if (k === null) return null;
  return <small className="tc-rr1-hk-tl" data-talimat={k} {...(k === 'yok' ? { 'data-eksik': 'talimat', title: 'Talimat yazmak için dokun' } : {})}><Simge ad={k === 'yok' ? 'alert' : 'list'} boyut="k" />{TALIMAT_KAYNAK_ADI[k]}</small>;
}

const tarih = (z: string): string => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

export function AdimTalimati({ urunId, opNo, revizyonId, tipId = null, fason = false, muayene = false }: {
  urunId: number; opNo: number | null; revizyonId: number | null; tipId?: number | null; fason?: boolean; muayene?: boolean;
}) {
  const talimat = useTalimatlar(urunId, opNo, revizyonId);
  const sablonlar = useSablonlar();
  const komut = useTalimatKomutu(urunId, revizyonId);
  const { bildir } = useBildirim();
  const yazabilir = useRrYetkisi().talimatYaz;
  const atolye = useYetki().var('sayfa.geometri');
  const [acik, setAcik] = useState(false);
  const [studyo, setStudyo] = useState(false);
  const terminalsiz = fason || muayene;
  const sablon = terminalsiz ? null : emreGelenSablonu(sablonlar.data?.sablonlar ?? [], tipId);
  const ayrinti = useSablon(sablon?.id ?? null);
  if (opNo === null) {
    return (
      <Bolme baslik={sablon ? 'Talimat · şablondan' : 'Talimat'}>
        {sablon && <SablondanTalimat sablon={sablon} adimlar={ayrinti.data?.sablon.adimlar ?? null} hata={ayrinti.isError} />}
        <p className="tc-rr1-ipucu">{sablon ? 'Adım kaydedilip OP numarası alınca bu parçaya özelleştirilebilir.' : 'Adım kaydedilip OP numarası alınca talimat yazılır.'}</p>
      </Bolme>
    );
  }
  const son = talimat.data?.surumler[0] ?? null;
  const taslak = talimat.data?.taslak ?? null;
  const sablondan = talimat.isSuccess && !son && sablon !== null;
  const ozellestir = () => {
    const s = ayrinti.data?.sablon;
    if (!s) return;
    komut.mutateAsync({
      ad: 'talimat-taslak-kaydet',
      govde: { opNo, okunanSurum: null, taslakSurum: null, adimlar: s.adimlar.map(taslagaCevir).map(girdiyeCevir), kaynakSablon: { id: s.id, surum: s.surum } },
    }).then(() => { bildir('tamam', `${s.kod} maddeleri OP ${String(opNo)} talimat taslağına kopyalandı. Yayınlanınca yalnız bu parçada geçerli olur.`); setAcik(true); })
      .catch((h: unknown) => { bildir('hata', hataIletisi(h, 'Taslak kaydedilemedi.')); });
  };
  return (
    <Bolme baslik={son ? `Talimat · yayında sürüm ${String(son.surum)}` : sablondan ? 'Talimat · şablondan' : 'Talimat'}>
      {talimat.isPending && <p className="tc-rr1-ipucu">Talimat okunuyor…</p>}
      {talimat.isError && <p className="tc-rr1-hata" role="alert">{hataIletisi(talimat.error, 'Talimat okunamadı.')}</p>}
      {sablondan && <SablondanTalimat sablon={sablon} adimlar={ayrinti.data?.sablon.adimlar ?? null} hata={ayrinti.isError} />}
      {talimat.isSuccess && !son && !sablon && !terminalsiz && sablonlar.isSuccess && (
        <p className="tc-rr1-warnbox" data-parca="talimat-yok">
          <Simge ad="alert" boyut="k" /><span>Talimat yok: bu parçanın talimatı da operasyon tipinin emre gelen şablonu da yok. Operatör terminalde boş Talimatlar listesi görür.</span>
        </p>
      )}
      {talimat.isSuccess && !son && terminalsiz && <p className="tc-rr1-ipucu">{muayene ? 'Kaynağında muayene terminale gitmez; talimat gerekmez.' : 'Fason adım terminale gitmez; talimat gerekmez.'}</p>}
      {sablonlar.isError && !son && <p className="tc-rr1-hata" role="alert">{hataIletisi(sablonlar.error, 'Talimat şablonları okunamadı.')}</p>}
      {son && <AdimOzeti adimlar={son.adimlar} />}
      {son && <p className="tc-rr1-ipucu">{`${son.yazan.ad ?? 'Bilinmeyen kişi'} yayınladı · ${tarih(son.yazma)}`}</p>}
      {taslak && (
        <p className="tc-rr1-eksik">
          <Simge ad="edit" boyut="k" />
          {`Yayınlanmamış taslak: ${String(taslak.adimlar.length)} adım · ${taslak.yazan.ad ?? 'Bilinmeyen kişi'} · ${tarih(taslak.yazma)}`}
        </p>
      )}
      {talimat.isSuccess && (yazabilir || son) && (
        <div className="tc-rr1-btnrow">
          {yazabilir && sablondan && !taslak && (
            <Dugme tur="ikincil" simge="kopya" disabled={!ayrinti.data || komut.isPending} onClick={ozellestir}>Bu parçaya özelleştir</Dugme>
          )}
          {yazabilir && !(sablondan && !taslak) && <Dugme tur="ikincil" simge="edit" onClick={() => { setAcik(true); }}>{taslak ? 'Taslağı düzenle' : son ? 'Talimatı düzenle' : 'Talimat yaz'}</Dugme>}
          {(son || yazabilir) && !atolye && <Dugme tur="ikincil" simge="cube" onClick={() => { setStudyo(true); }}>{yazabilir ? '3B adım stüdyosu' : '3B sahneyi izle'}</Dugme>}
        </div>
      )}
      {talimat.isSuccess && (yazabilir || son) && atolye && (
        <GitBaglantisi to={`/geometri/talimat?${new URLSearchParams({ urun: String(urunId), op: String(opNo), ...(revizyonId === null ? {} : { revizyon: String(revizyonId) }) }).toString()}`}>
          3D Atölyesi'nde aç
        </GitBaglantisi>
      )}
      {studyo && (son || yazabilir) && <Studyo urunId={urunId} opNo={opNo} revizyonId={revizyonId} talimat={son} yazabilir={yazabilir} kapat={() => { setStudyo(false); }} />}
      {acik && talimat.data && (
        <TalimatPenceresi urunId={urunId} opNo={opNo} revizyonId={revizyonId} son={son} taslak={taslak} kapat={() => { setAcik(false); }} />
      )}
    </Bolme>
  );
}

type Sablon = TalimatSablonlariCevabi['sablonlar'][number];
function SablondanTalimat({ sablon, adimlar, hata }: { sablon: Sablon; adimlar: Talimat['adimlar'] | null; hata: boolean }) {
  return (
    <div className="tc-rr1-sablondan" data-parca="sablondan">
      <p className="tc-rr1-ipucu"><Simge ad="list" boyut="k" /><b>{`Şablondan: ${sablon.kod}, ${String(sablon.adimSayisi)} madde`}</b><span>{sablon.ad}</span></p>
      {adimlar ? <AdimOzeti adimlar={adimlar} /> : hata ? <p className="tc-rr1-hata" role="alert">Şablonun maddeleri okunamadı.</p> : <p className="tc-rr1-ipucu">Maddeler okunuyor…</p>}
      <p className="tc-rr1-ipucu">Salt okunur. Emir açılırken bu maddeler emre kopyalanır; şablon değişirse yeni emirler güncel hâlini alır.</p>
    </div>
  );
}

function AdimOzeti({ adimlar }: { adimlar: Talimat['adimlar'] }) {
  return (
    <ol className="tc-rr1-talimat">
      {adimlar.map((a) => {
        const kontrol = kontrolOzeti(a.kontrol);
        return (
          <li key={a.sira}>
            <b>{a.baslik}</b>
            {a.asama !== 'uretim' && <small className="tc-rr1-ipucu"><Simge ad="layers" boyut="k" />{ASAMA_ADLARI[a.asama]}</small>}
            {(kontrol || a.medya.length > 0) && (
              <small className="tc-rr1-ipucu">
                {a.medya.length > 0 && <><Simge ad="camera" boyut="k" />{a.medya.length} </>}
                {kontrol && (a.zorunlu ? `${kontrol} · zorunlu` : kontrol)}
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}
