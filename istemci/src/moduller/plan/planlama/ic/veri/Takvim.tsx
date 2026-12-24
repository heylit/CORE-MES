import { useState, type FormEvent } from 'react';
import { Dugme, Girdi, Secim } from '../../../../../ortak/arayuz/index.ts';
import { SatirFormu, useSatirHatalari } from '../../ortak/satir-formu/SatirFormu.tsx';
import { VERI_NOTU } from '../../motor/ortak.tsx';
import type { CalismaKomutu } from '../../kayit.ts';
import { saatYaz } from '../../motor/kurallar.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';
import {
  donemOzetleri, GUNLER, GUN_AD, durusHatasi, duruslar, ekMesaiDenetle, ekMesailer, girdiSaati, girdidenSaat, gunSirasi, gunTarihi, vardiyalar, vardiyaSuresi,
  type Durus, type DuzenDegisikligi, type EkMesai, type Vardiya,
} from './kurallar.ts';
import { kaynakAdlariKur } from '../../kaynak-kodu.tsx';
import { KucukDugme, SahipDugmesi, SahipNotu, VeriKarti, VeriTablosu, sayiYazi } from './ortak.tsx';

// Takvim (02-orta.betik sTakvim): vardiyalar, çalışma günleri, arıza ve planlı bakım, tatiller, ek mesai. Vardiya, çalışma günü ve tatil
// sahibinden gelir (222 a): yerinde, pasif. Arıza ve planlı bakım ile ek mesai planlama çalışmasının alanlarıdır (221 c: down, ekMesai) ve
// plan yazma ile çalışma komutundan yazılır. Formun ilk değerleri bugünkü sayfanınkidir (arıza ilk günün 07:00-15:00'i, ek mesai beşinci gün).

const saat = (h: number) => `${sayiYazi(h, 1)} sa`;

function DurusFormu({ c, komut }: { c: PlanlamaCalismasi; komut: CalismaKomutu }) {
  const D = c.D; const ad = kaynakAdlariKur(D);
  const [m, mYaz] = useState(D.tezgahlar[0]?.id ?? '');
  const [bas, basYaz] = useState(() => girdiSaati(D, 31));
  const [bit, bitYaz] = useState(() => girdiSaati(D, 39));
  const { hatalar, goster, temizle } = useSatirHatalari();
  const gonder = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const a = girdidenSaat(D, bas), b = girdidenSaat(D, bit);
    const h = durusHatasi(a, b);
    if (!goster(e.currentTarget, h ? { [h.alan]: h.ileti } : {}) || a === null || b === null) return;
    komut.degistir('Arıza/bakım eklendi', (t) => { t.down = [...t.down, { m, from: a, to: b }].sort((x, y) => Number(x.from) - Number(y.from)); }, { ayrinti: `${ad.kaynak(m)} ${saatYaz(D, a)} → ${saatYaz(D, b)}` });
  };
  return (
    <SatirFormu ad="Arıza ya da bakım ekle" gonder={gonder} dugme={<Dugme type="submit" simge="plus">Arıza ya da bakım ekle</Dugme>}>
      <Secim etiket="Tezgâh" name="m" value={m} onChange={(e) => { mYaz(e.target.value); }} secenekler={D.tezgahlar.map((t) => ({ deger: t.id, baslik: `${ad.kaynak(t.id)} · ${t.ad}` }))} />
      <Girdi etiket="Başlangıç" name="bas" type="datetime-local" value={bas} hata={hatalar.bas} onChange={(e) => { basYaz(e.target.value); temizle('bas'); temizle('bit'); }} />
      <Girdi etiket="Bitiş" name="bit" type="datetime-local" value={bit} hata={hatalar.bit} onChange={(e) => { bitYaz(e.target.value); temizle('bas'); temizle('bit'); }} />
    </SatirFormu>
  );
}

function MesaiFormu({ c, komut }: { c: PlanlamaCalismasi; komut: CalismaKomutu }) {
  const D = c.D; const ad = kaynakAdlariKur(D);
  const [m, mYaz] = useState(D.tezgahlar[0]?.id ?? '');
  const [gun, gunYaz] = useState(() => gunTarihi(D, 5));
  const [secilen, vardiyaYaz] = useState('');
  // Vardiyalar seçili gününkidir; gün değişince o gün olmayan seçim ilk vardiyaya döner.
  const vs = vardiyalar(D, gunSirasi(D, gun) ?? undefined), vardiya = vs.some((v) => v.id === secilen) ? secilen : vs[0]?.id ?? '';
  const { hatalar, goster, temizle } = useSatirHatalari();
  const gonder = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const g = gunSirasi(D, gun);
    // Tekrar da gün alanında gösterilir: aynı tezgâh ve vardiyada başka gün seçmek en sık düzeltmedir.
    const h = ekMesaiDenetle(c, { m, gun: g, vardiya });
    if (!goster(e.currentTarget, h ? { gun: h } : {}) || g === null) return;
    komut.degistir('Ek mesai eklendi', (t) => { t.ekMesai = [...t.ekMesai, { m, gun: g, vardiya }]; }, { ayrinti: `${ad.kaynak(m)} ${gun} ${vardiya}` });
  };
  return (
    <SatirFormu ad="Ek mesai ekle" gonder={gonder} dugme={<Dugme type="submit" simge="plus">Ek mesai ekle</Dugme>}>
      <Secim etiket="Tezgâh" name="m" value={m} onChange={(e) => { mYaz(e.target.value); temizle('gun'); }} secenekler={D.tezgahlar.map((t) => ({ deger: t.id, baslik: `${ad.kaynak(t.id)} · ${t.ad}` }))} />
      <Girdi etiket="Gün" name="gun" type="date" value={gun} hata={hatalar.gun} onChange={(e) => { gunYaz(e.target.value); temizle('gun'); }} />
      <Secim
        etiket="Vardiya" name="vardiya" value={vardiya} ipucu="Ek mesai o vardiyada tezgâhı, bir operatörü ve bir ayarcıyı açar."
        onChange={(e) => { vardiyaYaz(e.target.value); temizle('gun'); }} secenekler={vs.map((v) => ({ deger: v.id, baslik: v.id }))}
      />
    </SatirFormu>
  );
}

export function Takvim({ c, komut, planYaz }: { c: PlanlamaCalismasi; komut: CalismaKomutu | null; planYaz: boolean }) {
  const D = c.D; const yaz = komut && planYaz ? komut : null; const ad = kaynakAdlariKur(D);
  const vs = vardiyalar(D);
  const donemler = donemOzetleri(D, ad.kaynak);
  const gunler = D.calismaGunleri ?? {};
  const tatiller = D.tatiller ?? [];
  // Bugünkü sayfa satırı dizinle siler (S.down.splice); okunamayan satır listede görünmediği için silinecek satır alanlarıyla bulunur.
  const ilkiniSil = <T,>(l: T[], ayni: (x: T) => boolean): T[] | false => { const i = l.findIndex(ayni); return i < 0 ? false : [...l.slice(0, i), ...l.slice(i + 1)]; };
  const durusSil = (d: Durus) => {
    yaz?.degistir('Arıza/bakım silindi', (t) => {
      const l = ilkiniSil(t.down, (x) => x.m === d.m && x.from === d.from && x.to === d.to); if (!l) return false; t.down = l;
    }, { ayrinti: `${ad.kaynak(d.m)} ${saatYaz(D, d.from)}` });
  };
  const mesaiSil = (e: EkMesai) => {
    yaz?.degistir('Ek mesai silindi', (t) => {
      const l = ilkiniSil(t.ekMesai, (x) => x.m === e.m && x.gun === e.gun && x.vardiya === e.vardiya); if (!l) return false; t.ekMesai = l;
    });
  };
  const islemSutunu = <S,>(sil: ((s: S) => void) | null) => ({
    anahtar: 'islem', baslik: 'İşlem', gizliBaslik: true,
    hucre: (s: S) => (sil ? <div className="tc-pyi-dugmeler"><KucukDugme ad="Sil" simge="trash" yap={() => { sil(s); }} /></div> : null),
  });
  const durus = duruslar(c);
  const mesai = ekMesailer(c);
  return (
    <div className="tc-pyi-dik">
      <div className="tc-pyi-iki tc-pyi-iki-esit">
        <VeriKarti baslik="Vardiyalar" sag={<SahipDugmesi ad="Yeni vardiya" simge="plus" metin="Yeni" />}>
          <VeriTablosu<Vardiya>
            etiket="Vardiyalar" satirlar={vs} anahtar={(v) => v.id}
            sutunlar={[
              { anahtar: 'id', baslik: 'Kod', hucre: (v) => <b className="mono">{v.id}</b> }, { anahtar: 'bas', baslik: 'Başlangıç', hucre: (v) => v.bas },
              { anahtar: 'bit', baslik: 'Bitiş', hucre: (v) => v.bit }, { anahtar: 's', baslik: 'Süre', sag: true, hucre: (v) => saat(vardiyaSuresi(v)) },
              { anahtar: 'islem', baslik: 'İşlem', gizliBaslik: true, hucre: () => <div className="tc-pyi-dugmeler"><SahipDugmesi ad="Sil" simge="trash" /></div> },
            ]}
          />
        </VeriKarti>
        <VeriKarti baslik="Çalışma günleri">
          <div className="tc-pyi-kap">
            <table className="tc-pyi-izgara" aria-label="Çalışma günleri">
              <thead><tr><th scope="col">Vardiya</th>{GUNLER.map((g) => <th key={g} scope="col">{GUN_AD[g]}</th>)}</tr></thead>
              <tbody>
                {vs.map((v) => (
                  <tr key={v.id}>
                    <th scope="row">{v.id} <span className="tc-pyi-k">{v.bas}-{v.bit}</span></th>
                    {GUNLER.map((g) => (
                      <td key={g}>
                        <input type="checkbox" aria-label={`${GUN_AD[g]} ${v.id}`} title={VERI_NOTU} checked={(gunler[g] ?? []).map(String).includes(v.id)} disabled readOnly />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tc-pyi-k">İşaretli vardiyada fabrika açıktır. Tezgâhın kendi vardiyası Tezgâhlar sayfasında daraltılır.</p>
        </VeriKarti>
      </div>
      {donemler.map((y) => (
        <VeriKarti key={y.ilkGun} baslik={`${y.ilkGun} gününden başlayarak`}>
          <VeriTablosu<DuzenDegisikligi>
            etiket={`${y.ilkGun} gününden başlayan vardiya düzeni`} bos="Bu dönemde plana giren fark yok." satirlar={y.degisen} anahtar={(x) => `${x.tur}|${x.ad}`}
            sutunlar={[
              { anahtar: 'tur', baslik: 'Ne', hucre: (x) => x.tur }, { anahtar: 'ad', baslik: 'Kayıt', hucre: (x) => <b>{x.ad}</b> },
              { anahtar: 'once', baslik: 'Önce', hucre: (x) => x.once }, { anahtar: 'sonra', baslik: 'Bu tarihten sonra', hucre: (x) => x.sonra },
            ]}
          />
        </VeriKarti>
      ))}
      <SahipNotu>Vardiya, çalışma günü ve tatil sahibi ekranında değişir.</SahipNotu>
      <div className="tc-pyi-iki">
        <VeriKarti baslik="Arıza ve planlı bakım">
          <VeriTablosu<Durus>
            etiket="Arıza ve planlı bakım" satirlar={durus} anahtar={(d, i) => `${d.m}|${d.from}|${i}`}
            sutunlar={[
              { anahtar: 'm', baslik: 'Tezgâh', hucre: (d) => <b className="mono">{ad.kaynak(d.m)}</b> }, { anahtar: 'a', baslik: 'Başlangıç', hucre: (d) => saatYaz(D, d.from) },
              { anahtar: 'b', baslik: 'Bitiş', hucre: (d) => saatYaz(D, d.to) }, { anahtar: 's', baslik: 'Süre', sag: true, hucre: (d) => saat(d.to - d.from) },
              islemSutunu<Durus>(yaz ? durusSil : null),
            ]}
          />
          {yaz && <DurusFormu c={c} komut={yaz} />}
        </VeriKarti>
        <VeriKarti baslik="Tatiller">
          <div className="tc-pyi-dik">
            <div className="tc-pyi-cipler">
              {tatiller.length === 0 && <span className="tc-pyi-alt">Tatil yok.</span>}
              {tatiller.map((t) => <span key={t} className="tc-pyi-cip">{t}</span>)}
            </div>
            <div className="tc-pyi-sira"><SahipDugmesi ad="Tatil ekle" simge="plus" metin="Ekle" /></div>
          </div>
        </VeriKarti>
      </div>
      <VeriKarti baslik="Ek mesai">
        <VeriTablosu<EkMesai>
          etiket="Ek mesai" bos="Ek mesai yok." satirlar={mesai} anahtar={(e, i) => `${e.m}|${e.gun}|${e.vardiya}|${i}`}
          sutunlar={[
            { anahtar: 'm', baslik: 'Tezgâh', hucre: (e) => <b className="mono">{ad.kaynak(e.m)}</b> }, { anahtar: 'g', baslik: 'Gün', hucre: (e) => saatYaz(D, e.gun * 24).slice(0, 9) },
            { anahtar: 'v', baslik: 'Vardiya', hucre: (e) => e.vardiya }, islemSutunu<EkMesai>(yaz ? mesaiSil : null),
          ]}
        />
        {yaz && <MesaiFormu c={c} komut={yaz} />}
      </VeriKarti>
    </div>
  );
}
