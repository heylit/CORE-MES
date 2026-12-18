import type { ReactNode } from 'react';
import type { IsMerkezi, Istasyon, Makine } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import type { Taslak } from './duzenleyici-durumu.ts';
import { URETIM_ALANI_ADI, alanIcinde, alaninKareleri } from './uretim-alanlari.ts';
import type { UretimAlaniTuru } from './uretim-alanlari.ts';

// 4604 D5: is merkezi, istasyon, giris ve cikis alanlarinin secimi: Ekle paletinde "Uretim alanlari" grubu ve secili
// alanin paneli.

export interface KareHedefi { tur: UretimAlaniTuru; id: number; kod: string; ad: string }

interface Ortak {
  t: Taslak;
  isMerkezleri: readonly IsMerkezi[];
  istasyonlar: readonly Istasyon[];
  makineler: readonly Makine[];
  tekSalon?: { sutunlar: readonly string[]; satirlar: readonly string[] };
  kareBaslat: (h: KareHedefi) => void;
  sec: (anahtar: string | null) => void;
  yazabilir: boolean;
}

const istAlani = (t: Taslak, istasyonId: number) => t.istasyonlar.find((i) => i.istasyonId === istasyonId) ?? null;
const imAlani = (t: Taslak, isMerkeziId: number) => t.isMerkezleri?.find((m) => m.isMerkeziId === isMerkeziId) ?? null;
const kapiAlani = (t: Taslak, istasyonId: number, yon: 'giris' | 'cikis') =>
  t.istasyonAlanlari?.find((a) => a.istasyonId === istasyonId && a.yon === yon) ?? null;

// Palette secilebilecek kayitlar: alani olmayanlar (giris/cikista o alani olmayan istasyonlar).
export function adaylar(o: Pick<Ortak, 't' | 'isMerkezleri' | 'istasyonlar'>, tur: UretimAlaniTuru): KareHedefi[] {
  if (tur === 'ismerkezi') {
    return o.isMerkezleri.filter((m) => m.aktif && !imAlani(o.t, m.id)).map((m) => ({ tur, id: m.id, kod: m.kod, ad: m.ad }));
  }
  return o.istasyonlar
    .filter((i) => i.aktif && (tur === 'istasyon' ? !istAlani(o.t, i.id) : !kapiAlani(o.t, i.id, tur)))
    .map((i) => ({ tur, id: i.id, kod: i.kod, ad: i.ad }));
}

const TURLER: UretimAlaniTuru[] = ['ismerkezi', 'istasyon', 'giris', 'cikis'];
const SIMGE: Record<UretimAlaniTuru, 'layers' | 'grid' | 'login' | 'logout'> = { ismerkezi: 'layers', istasyon: 'grid', giris: 'login', cikis: 'logout' };

// A: Ekle paletindeki grup. Tur secilince altinda alani olmayan kayitlar listelenir; kayda basmak kare aracini acar.
export function UretimAlaniPaleti(o: Ortak & { acik: UretimAlaniTuru | null; acikYaz: (t: UretimAlaniTuru | null) => void }) {
  return (
    <section className="tc-atolye-palet-grup" aria-label="Üretim alanları">
      <h4>Üretim alanları</h4>
      <p className="tc-atolye-ipucu">Karelerden seçilir: türü ve kaydı seçin, sonra planda karelerin üstünde sürükleyin.</p>
      <div className="tc-atolye-palet-ogeler">
        {TURLER.map((tur) => (
          <Dugme key={tur} className="tc-atolye-palet-oge" simge={SIMGE[tur]} aria-pressed={o.acik === tur} onClick={() => o.acikYaz(o.acik === tur ? null : tur)}>
            {URETIM_ALANI_ADI[tur]}
          </Dugme>
        ))}
      </div>
      {o.acik && (
        <ul className="tc-atolye-uretim-secici" aria-label={`${URETIM_ALANI_ADI[o.acik]}: kayıt seçin`}>
          {(() => {
            const liste = adaylar(o, o.acik);
            if (liste.length === 0) {
              return <li className="tc-atolye-ipucu">{o.acik === 'ismerkezi' ? 'Bütün iş merkezlerinin alanı var.' : 'Bütün istasyonların bu alanı var.'}</li>;
            }
            return liste.map((h) => (
              <li key={h.id}><Dugme className="tc-atolye-palet-oge" onClick={() => o.kareBaslat(h)}>{h.kod} · {h.ad}</Dugme></li>
            ));
          })()}
        </ul>
      )}
    </section>
  );
}

function Satir({ ad, yer, eksik, duzey, eylem }: { ad: string; yer: string; eksik: boolean; duzey: string; eylem?: ReactNode }) {
  return (
    <div className="tc-atolye-agac-satir" data-duzey={duzey} data-eksik={eksik}>
      <span className="tc-atolye-agac-metin">
        <span className="tc-atolye-agac-ad" title={ad}>{ad}</span>
        <span className="tc-atolye-agac-yer">{eksik && <Simge ad="alert" />}{yer}</span>
      </span>
      {eylem}
    </div>
  );
}

// Secili istasyonun alan bolumu: kareler, is merkezi, giris/cikis, makineler. Altinda istasyonun ozellik paneli (yer, model, kaldir) durur.
export function IstasyonAlaniPaneli(o: Ortak & { istasyonId: number; kaldir: (anahtar: string) => void }) {
  const ist = istAlani(o.t, o.istasyonId);
  const kayit = o.istasyonlar.find((i) => i.id === o.istasyonId);
  if (!ist) return null;
  const im = kayit ? o.isMerkezleri.find((m) => m.id === kayit.isMerkeziId) : undefined;
  const imYer = im ? imAlani(o.t, im.id) : null;
  const disarida = imYer !== null && !alanIcinde(ist, imYer);
  const makineler = o.t.makineler.filter((m) => m.istasyonId === o.istasyonId);
  const kapi = (yon: 'giris' | 'cikis') => {
    const a = kapiAlani(o.t, o.istasyonId, yon);
    return (
      <Satir
        key={yon}
        duzey="ust"
        ad={URETIM_ALANI_ADI[yon]}
        yer={a ? alaninKareleri(o.t, a, o.tekSalon) ?? '' : 'Seçilmedi'}
        eksik={!a}
        eylem={o.yazabilir && (
          <span className="tc-atolye-uretim-satir">
            <Dugme simge="grid" onClick={() => o.kareBaslat({ tur: yon, id: o.istasyonId, kod: ist.kod, ad: ist.ad })}>{a ? 'Yeniden' : 'Seç'}</Dugme>
            {a && <Dugme simge="trash" aria-label={`${URETIM_ALANI_ADI[yon]} kaldır`} onClick={() => o.kaldir(a.anahtar)} />}
          </span>
        )}
      />
    );
  };
  return (
    <div className="tc-atolye-ozellik">
      <h3 className="tc-atolye-ozellik-baslik">{ist.kod} · İstasyon alanı</h3>
      <p className="tc-atolye-ipucu">{ist.ad}</p>
      <div className="tc-atolye-agac">
        <Satir duzey="ust" ad="Kareler" yer={alaninKareleri(o.t, ist, o.tekSalon) ?? ''} eksik={false}
          eylem={o.yazabilir && <Dugme simge="grid" onClick={() => o.kareBaslat({ tur: 'istasyon', id: o.istasyonId, kod: ist.kod, ad: ist.ad })}>Yeniden seç</Dugme>} />
        <Satir duzey="ust" ad={`İş merkezi ${im ? `${im.kod} · ${im.ad}` : ''}`}
          yer={!imYer ? 'İş merkezinin alanı yok' : disarida ? 'İstasyon alanı iş merkezi alanının dışında' : 'İş merkezi alanının içinde'}
          eksik={!imYer || disarida} />
        {kapi('giris')}
        {kapi('cikis')}
        <h4>Makineler</h4>
        {makineler.length === 0 && <p className="tc-atolye-ipucu">Haritada bu istasyona bağlı makine yok.</p>}
        {makineler.map((m) => (
          <Satir key={m.anahtar} duzey="istasyon" ad={`${m.kod} · ${m.ad}`} yer={alanIcinde(m, ist) ? 'Alanın içinde' : 'Alanın dışında'} eksik={!alanIcinde(m, ist)}
            eylem={<Dugme simge="target" aria-label={`${m.kod} seç`} onClick={() => o.sec(m.anahtar)} />} />
        ))}
      </div>
    </div>
  );
}

// Secili is merkezi alani ya da giris/cikis alani.
export function IsMerkeziAlaniPaneli(o: Ortak & { anahtar: string; kaldir: (anahtar: string) => void }) {
  const im = o.t.isMerkezleri?.find((m) => m.anahtar === o.anahtar);
  const kapi = o.t.istasyonAlanlari?.find((a) => a.anahtar === o.anahtar);
  if (kapi) {
    const ist = istAlani(o.t, kapi.istasyonId);
    return (
      <div className="tc-atolye-ozellik">
        <h3 className="tc-atolye-ozellik-baslik">{URETIM_ALANI_ADI[kapi.yon]}{ist ? ` · ${ist.kod}` : ''}</h3>
        <div className="tc-atolye-agac">
          <Satir duzey="ust" ad="Kareler" yer={alaninKareleri(o.t, kapi, o.tekSalon) ?? ''} eksik={false} />
        </div>
        <p className="tc-atolye-ipucu">Stok konumu olması ayrı iştir; şimdilik haritada yer gösterir.</p>
        {o.yazabilir && <Dugme simge="trash" onClick={() => o.kaldir(kapi.anahtar)}>Plandan kaldır</Dugme>}
      </div>
    );
  }
  if (!im) return null;
  const istasyonlari = o.istasyonlar.filter((i) => i.isMerkeziId === im.isMerkeziId && i.aktif);
  return (
    <div className="tc-atolye-ozellik">
      <h3 className="tc-atolye-ozellik-baslik">{im.kod} · İş merkezi alanı</h3>
      <p className="tc-atolye-ipucu">{im.ad}</p>
      <div className="tc-atolye-agac">
        <Satir duzey="ust" ad="Kareler" yer={alaninKareleri(o.t, im, o.tekSalon) ?? ''} eksik={false}
          eylem={o.yazabilir && <Dugme simge="grid" onClick={() => o.kareBaslat({ tur: 'ismerkezi', id: im.isMerkeziId, kod: im.kod, ad: im.ad })}>Yeniden seç</Dugme>} />
        <h4>İstasyonlar</h4>
        {istasyonlari.map((i) => {
          const y = istAlani(o.t, i.id);
          const disarida = y !== null && !alanIcinde(y, im);
          return (
            <Satir key={i.id} duzey="istasyon" ad={`${i.kod} · ${i.ad}`}
              yer={!y ? 'Alanı yok' : disarida ? `${alaninKareleri(o.t, y, o.tekSalon) ?? ''} · iş merkezinin dışında` : alaninKareleri(o.t, y, o.tekSalon) ?? ''}
              eksik={!y || disarida}
              eylem={!y ? (o.yazabilir && <Dugme simge="grid" onClick={() => o.kareBaslat({ tur: 'istasyon', id: i.id, kod: i.kod, ad: i.ad })}>Alan seç</Dugme>)
                : <Dugme simge="target" aria-label={`${i.kod} seç`} onClick={() => o.sec(y.anahtar)} />} />
          );
        })}
      </div>
      {o.yazabilir && <Dugme simge="trash" onClick={() => o.kaldir(im.anahtar)}>Alanı plandan kaldır</Dugme>}
    </div>
  );
}
