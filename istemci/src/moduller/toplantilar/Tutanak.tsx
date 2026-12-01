import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { GirdilerCevabi, KatilimDurumu, Toplanti, ToplantiAksiyonu, ToplantiNotu } from '#paylasilan/sozlesme/toplantilar.ts';
import { GIRDI_BLOK_ADLARI, KAPANISTA_CANLI_BLOKLAR, KATILIM_DURUMLARI, KATILIM_DURUM_ADLARI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { CokSatir, Dugme, DurumKutusu, Kart, OnayPenceresi, Pencere, Rozet } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GIRDI_TONU, gunMetni, saati, tarihi } from './gosterim.ts';
import { useToplantiKomutu } from './komut.ts';
import { RfqMaddesi } from './RfqMaddesi.tsx';

// 3842 a: şablonlu toplantının canlı tutanağı. Not, karar ve aksiyon gündem maddesine bağlanır; "Genel" maddesizdir.

// Bu uzunluktan uzun değer (RFQ konusu, müşteri adı) tek satırda sütunu genişletip dar ekranda yatay kaydırırdı;
// etiket üstte, değer altta tam genişlikte sarılır. Kısa değer ("08:00-16:00") sağda tek satır kalır.
const UZUN_DEGER = 14;

const genisEkran = (): boolean => typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 1280px)').matches;

// Sistemden girdiler: açık toplantıda canlı, kapanmışta kapanıştaki hali. 1280 altında katlanır (Arayüz tur 2, madde 3).
export function GirdilerPaneli({ t }: { t: Toplanti }) {
  const [acik, acikYaz] = useState(genisEkran);
  const sorgu = useQuery({ queryKey: anahtarlar.girdiler(t.id), queryFn: () => api.get<GirdilerCevabi>(`/toplantilar/${String(t.id)}/girdiler`) });
  const g = sorgu.data;
  const kaynak = g === undefined || g.kaynak === 'yok' ? null
    : g.kaynak === 'canli' ? `Canlı${g.gun === null ? '' : ` · ${gunMetni(g.gun)}`}`
      : `Kapanıştaki hali${g.alindi === null ? '' : ` · ${gunMetni(tarihi(g.alindi))} ${saati(g.alindi)}`}`;
  return (
    <Kart baslik="Sistemden girdiler" simge="chart" sag={kaynak !== null && <span className="tc-top-soluk">{kaynak}</span>}>
      <details className="tc-top-girdiler" open={acik} onToggle={(e) => acikYaz(e.currentTarget.open)}>
        <summary>{acik ? 'Girdileri gizle' : 'Girdileri göster'}</summary>
        {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
        {sorgu.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Girdiler alınamadı')} yenile={() => { void sorgu.refetch(); }} />}
        {g?.kaynak === 'yok' && <p className="tc-top-ipucu">Bu toplantı için girdi saklanmadı.</p>}
        {g !== undefined && g.kaynak !== 'yok' && (
          <ul className="tc-top-bloklar">
            {g.bloklar.map((b) => (
              <li key={b.kod} className="tc-top-blok">
                <div className="tc-top-blok-ust">
                  <span className="tc-top-ad">{GIRDI_BLOK_ADLARI[b.kod]}</span>
                  {b.durum === 'tamam' && b.ozet !== null && <Rozet ton={GIRDI_TONU[b.ton]}>{b.ozet}</Rozet>}
                  {g.kaynak === 'goruntu' && KAPANISTA_CANLI_BLOKLAR.includes(b.kod) && <Rozet ton="bilgi" gorunum="cizgi">Güncel</Rozet>}
                </div>
                {b.durum === 'yetkisiz' && <p className="tc-top-ipucu">Bu bilgiyi görme yetkin yok.</p>}
                {b.durum === 'okunamadi' && <p className="tc-top-ipucu">Kaynak okunamadı.</p>}
                {b.durum === 'tamam' && b.satirlar.length > 0 && (
                  <dl className="tc-top-bilgi tc-top-blok-bilgi">
                    {b.satirlar.map((x, i) => (
                      <div key={`${String(i)}-${x.etiket}`} className="tc-top-blok-satir" data-ton={x.ton} data-mesaj={x.mesaj === true ? '' : undefined} data-uzun={(x.deger?.length ?? 0) > UZUN_DEGER ? '' : undefined}>
                        <dt>{x.etiket}</dt>{x.mesaj !== true && <dd className="mono">{x.deger ?? '-'}</dd>}
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        )}
      </details>
    </Kart>
  );
}

// Katılım işareti: aynı düğmeye yeniden basmak işareti kaldırır. Rozetler dar ekranda alt satıra kayar (Arayüz tur 2, madde 1).
export function KatilimIsareti({ t, kisiId, ad, katilim, yaz }: { t: Toplanti; kisiId: number; ad: string; katilim: KatilimDurumu | null; yaz: boolean }) {
  const komut = useToplantiKomutu(t.id);
  if (!yaz) return katilim === null ? null : <Rozet ton={katilim === 'geldi' ? 'tamam' : 'pasif'}>{KATILIM_DURUM_ADLARI[katilim]}</Rozet>;
  return (
    <span className="tc-top-grup" role="group" aria-label={`${ad} katılım`}>
      {KATILIM_DURUMLARI.map((d) => (
        <Dugme
          key={d} aria-pressed={katilim === d} disabled={komut.yukleniyor}
          onClick={() => komut.gonder('/katilim', { kisiId, katilim: katilim === d ? null : d })}
        >{KATILIM_DURUM_ADLARI[d]}</Dugme>
      ))}
      {komut.hata !== null && <span className="tc-top-hata" role="alert">{komut.hata}</span>}
    </span>
  );
}

export function NotPenceresi({ t, sira, not, kapat }: { t: Toplanti; sira: number | null; not: ToplantiNotu | null; kapat: () => void }) {
  const komut = useToplantiKomutu(t.id);
  const [metin, metinYaz] = useState(not?.metin ?? '');
  const [kimlik] = useState(yeniIstekKimligi);
  const kaydet = () => {
    if (not === null) komut.gonder('/notlar', { metin, gundemSira: sira }, kimlik, kapat);
    else komut.gonder(`/notlar/${String(not.id)}/degistir`, { metin, surum: not.surum }, undefined, kapat);
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={not === null ? `Not ekle · ${maddeAdi(t, sira)}` : 'Notu değiştir'}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.yukleniyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={komut.yukleniyor} disabled={metin.trim() === ''} onClick={kaydet}>{not === null ? 'Ekle' : 'Kaydet'}</Dugme>
        </>
      )}
    >
      <CokSatir etiket="Not" required maxLength={1000} value={metin} onChange={(e) => metinYaz(e.target.value)} />
      <p className="tc-top-ipucu">Not tutanak kapanana kadar değiştirilir; yalnız yazanı değiştirir.</p>
      {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
    </Pencere>
  );
}

export function NotSilDugmesi({ t, not }: { t: Toplanti; not: ToplantiNotu }) {
  const komut = useToplantiKomutu(t.id);
  const [soru, soruYaz] = useState(false);
  return (
    <>
      <Dugme simge="trash" aria-label="Notu sil" onClick={() => soruYaz(true)} />
      {soru && (
        <OnayPenceresi
          acik baslik="Notu sil" tehlikeli onayMetni="Sil" yukleniyor={komut.yukleniyor} vazgec={() => soruYaz(false)}
          onayla={() => komut.gonder(`/notlar/${String(not.id)}/sil`, { surum: not.surum }, undefined, () => soruYaz(false))}
        >
          <p>"{not.metin}" silinsin mi? Silinen not geri gelmez.</p>
          {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
        </OnayPenceresi>
      )}
    </>
  );
}

const maddeAdi = (t: Toplanti, sira: number | null): string => (sira === null ? 'Genel' : `${String(sira)}. ${t.gundem[sira - 1] ?? ''}`);

export type TutanakEklemesi = 'not' | 'karar' | 'aksiyon';

// Gündem sırası artık olmayan kayıt "Genel" altında görünür (göç notu).
const maddesi = (t: Toplanti, sira: number | null): number | null => (sira !== null && sira >= 1 && sira <= t.gundem.length ? sira : null);

export function TutanakKarti({ t, yaz, ekle, notDegistir, aksiyonCiz }: {
  t: Toplanti; yaz: boolean;
  ekle: (tur: TutanakEklemesi, sira: number | null) => void;
  notDegistir: (n: ToplantiNotu) => void;
  aksiyonCiz: (a: ToplantiAksiyonu) => ReactNode;
}) {
  const planli = t.durum === 'planlandi';
  const maddeler: (number | null)[] = [...t.gundem.map((_, i) => i + 1), null];
  return (
    <Kart baslik="Tutanak" simge="list">
      <ol className="tc-top-maddeler">
        {maddeler.map((sira) => {
          const notlar = t.notlar.filter((n) => maddesi(t, n.gundemSira) === sira);
          const kararlar = t.kararlar.filter((k) => maddesi(t, k.gundemSira) === sira);
          const aksiyonlar = t.aksiyonlar.filter((a) => maddesi(t, a.gundemSira) === sira);
          const bos = notlar.length + kararlar.length + aksiyonlar.length === 0;
          const gm = sira === null ? undefined : t.gundemMaddeleri.find((m) => m.sira === sira);
          return (
            <li key={sira ?? 'genel'} className="tc-top-madde">
              <div className="tc-top-madde-ust">
                <h3 className="tc-top-madde-baslik">{maddeAdi(t, sira)}</h3>
                {yaz && (
                  <span className="tc-top-grup">
                    {planli && <Dugme simge="edit" onClick={() => ekle('not', sira)}>Not</Dugme>}
                    <Dugme simge="check" onClick={() => ekle('karar', sira)}>Karar</Dugme>
                    <Dugme simge="clipboard-check" onClick={() => ekle('aksiyon', sira)}>Aksiyon</Dugme>
                  </span>
                )}
              </div>
              {gm !== undefined && <RfqMaddesi t={t} m={gm} />}
              {bos && <p className="tc-top-ipucu">Bu maddede kayıt yok.</p>}
              {notlar.length > 0 && (
                <ul className="tc-top-satirlar">
                  {notlar.map((n) => (
                    <li key={n.id}>
                      <span className="tc-top-ad">{n.metin} <span className="tc-top-soluk">({n.yazan.ad})</span></span>
                      {n.degistirebilir && (
                        <span className="tc-top-grup">
                          <Dugme simge="edit" aria-label="Notu değiştir" onClick={() => notDegistir(n)} />
                          <NotSilDugmesi t={t} not={n} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {kararlar.length > 0 && (
                <ul className="tc-top-satirlar">
                  {kararlar.map((k) => (
                    <li key={k.id}><Rozet ton="tamam">Karar</Rozet><span className="tc-top-ad">{k.metin} <span className="tc-top-soluk">({k.yazan.ad})</span></span></li>
                  ))}
                </ul>
              )}
              {aksiyonlar.length > 0 && <ul className="tc-top-aksiyonlar">{aksiyonlar.map((a) => aksiyonCiz(a))}</ul>}
            </li>
          );
        })}
      </ol>
      {!planli && <p className="tc-top-ipucu">Tutanak kapandı; not eklenmez. Karar ve aksiyon yazılmaya devam eder.</p>}
    </Kart>
  );
}
