import { useEffect, useRef, useState } from 'react';
import { cagridanArizaAc } from '../../../../../../arkon/web/src/data/ariza-ustlenme.ts';
import { CAGRI_EKIPLERIM_YENILEME_MS, type CagriEkiplerim } from '../../../../../../arkon/web/src/data/cagri-ekiplerim.ts';
import { KAYIT_SONUCU_OLAYI, kayitSonucu } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { bip } from '../cekirdek/ses.ts';
import { tabletIstasyonu } from '../cekirdek/tesis.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { useArkon, useIleti } from '../veri/baglam.ts';
import type { Ileti } from '../veri/depo.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { cagriBanaGelir, cagriCikar, cagriEkle, cagriMesajiIsle, cagriMesajiMi, cagriMi, cagriSonlandi, cagriUstlenmeSonucu, tazeCagrilar, yanitsizDakika, type Cagri } from './kurallar.ts';

// Başka istasyondan gelen çağrılar (giris-ayarlar-spc.ts CallBanner): kök her sayfanın altında çizer. Kime gideceğini TMI bildirim
// yönlendirmesi söyler (cagri-ekiplerim); üstlenen kişi kayda ve bakım çağrısında arıza kaydına yazılır.

const saatDakika = (t: number): string => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

export function CagriBandi({ sayfa }: { sayfa: string }) {
  const { ayarlar, depo, kisi, yetkiVar, tmiRetiniUstlen } = useArkon();
  const [liste, listeYaz] = useState<Cagri[]>([]);

  // Yönlendirme ref'te tutulur: liste yenilenince ileti dinleyicisi yeniden kurulmaz. Kişi değişince yeniden okunur.
  const ekiplerim = useRef<CagriEkiplerim>(null);
  const kisiId = kisi?.id;
  useEffect(() => {
    let bitti = false;
    ekiplerim.current = null;
    const oku = () => { depo.Server.cagriEkiplerim().then((l) => { if (!bitti) ekiplerim.current = l; }, () => undefined); };
    oku();
    const t = setInterval(oku, CAGRI_EKIPLERIM_YENILEME_MS);
    return () => { bitti = true; clearInterval(t); };
  }, [depo, kisiId]);

  // Ekranda açılan istasyon; cihaz bağı değişince bant yeniden kurulmaz, bu yüzden ileti geldiği anda hesaplanır.
  const acilanIstasyon = () => tabletIstasyonu(ayarlar.tesis, yerel.oku<string>('station'), kisi, yetkiVar('prod.station')) || null;
  const bantRolu = kisi?.amir === true ? 'lead' as const : kisi?.role ?? null;
  const alici = useRef({ ustlenebilir: false, rol: bantRolu, sayfa, istasyon: acilanIstasyon, kisiId: kisi?.id ?? null });
  alici.current = { ustlenebilir: yetkiVar('prod.ack'), rol: bantRolu, sayfa, istasyon: acilanIstasyon, kisiId: kisi?.id ?? null };
  const [dinleyici] = useState(() => (m: Ileti) => {
    if (cagriMi(m)) {
      const a = alici.current;
      if (cagriBanaGelir(m, { ...a, istasyon: a.istasyon(), ekiplerim: ekiplerim.current })) {
        bip('call');
        // Yükseltilen çağrı satırı yeniler; yoldaki üstlenme unutulmaz.
        listeYaz((l) => { const eski = l.find((x) => x.t0 === m.t0); return cagriEkle(l, { ...m, ustlenmeKaydi: eski?.ustlenmeKaydi, ustlenmeReti: eski?.ustlenmeReti }); });
      }
    }
    if (cagriMesajiMi(m)) {
      const a = alici.current;
      const banaGelir = cagriBanaGelir({ k: m.k, machine: m.machine ?? null }, { ...a, istasyon: a.istasyon(), ekiplerim: ekiplerim.current });
      listeYaz((l) => cagriMesajiIsle(l, m, a.kisiId, CAGRI_EKIPLERI.find((e) => e.k === m.k)?.l ?? m.k, banaGelir));
      if (a.kisiId !== null && m.alici.includes(a.kisiId) || (m.alici.length === 0 && banaGelir && m.kapandi !== true)) bip('call');
    }
    if (m.type === 'call-ack' || m.type === 'call-done') { const tur = m.type; listeYaz((l) => cagriSonlandi(l, tur, m['t0'])); }
  });
  useIleti(dinleyici);

  useEffect(() => {
    if (!liste.length) return undefined;
    const t = setTimeout(() => listeYaz((l) => tazeCagrilar(l, Date.now())), 30000);
    return () => clearTimeout(t);
  }, [liste]);

  // Üstlenmenin kabulünü sunucu verir: çağrı o ana kadar bantta bekler, bakım arızası da ancak kabulden sonra açılır.
  const ad = kisi?.name ?? 'Operatör';
  const bakimdaCalisir = yetkiVar('maint.work');
  useEffect(() => {
    const f = (e: Event) => {
      const s = kayitSonucu((e as CustomEvent).detail);
      const m = s && liste.find((x) => x.ustlenmeKaydi === s.cid);
      if (!s || !m) return;
      const kabul = s.sonuc === 'kesin';
      listeYaz((l) => cagriUstlenmeSonucu(l, s.cid, kabul, s.neden));
      if (!kabul || m.k !== 'bakim' || !bakimdaCalisir) return;
      void cagridanArizaAc(
        { machine: m.machine ?? '', mc: m.mc ?? null, wc: m.wc ?? null, t0: m.t0, by: m.by ?? '', note: m.note ?? null, orderNo: m.orderNo ?? null },
        ad, Date.now(),
        { get: (id) => depo.DB.get('maint', id), put: (doc) => depo.DB.put('maint', doc), send: (x) => depo.Bus.send(x), yerel: (x) => depo.Bus.yerel(x) },
      );
    };
    window.addEventListener(KAYIT_SONUCU_OLAYI, f);
    return () => window.removeEventListener(KAYIT_SONUCU_OLAYI, f);
  }, [liste, ad, bakimdaCalisir, depo]);

  if (!liste.length) return null;
  const ustlen = (m: Cagri) => {
    const cid = yeniIstekKimligi();
    if (m.ustlenmeReti !== undefined) tmiRetiniUstlen(m.ustlenmeReti);
    listeYaz((l) => l.map((x) => (x.t0 === m.t0 ? { ...x, ustlenmeKaydi: cid, ustlenmeReti: undefined } : x)));
    void depo.Log.add('calls', { cid, machine: m.machine, wc: m.wc || null, callId: String(m.t0), team: m.k, phase: 'ack' });
  };
  return (
    <div className="tc-ay6-bant" role="region" aria-label="Açık çağrılar">
      {liste.map((m) => (
        <div key={m.t0} className={`tc-ay6-cagri${m.esc ? ' tc-ay6-yukseltildi' : ''}`} role="alert">
          <span className="tc-ay6-cagri-simge" aria-hidden="true"><Simge ad="bell" /></span>
          <div className="tc-ay6-metin">
            <b>{m.machine} · {m.l}{m.esc ? ' · YÜKSELTİLDİ' : ''}</b>
            <small>
              {m.by} · {saatDakika(m.t0)}{m.note ? ` · ${m.note}` : ''}{m.esc ? ` · ${yanitsizDakika(m.t0, Date.now())} dk yanıtsız` : ''}
            </small>
            {m.ileti ? <p className="tc-ay6-cagri-ileti">{m.kapandi ? 'Çağrı kapandı · ' : ''}{m.ileti}{m.iletiAni ? ` · ${saatDakika(m.iletiAni)}` : ''}</p> : null}
          </div>
          {m.ustlendim ? <Dugme tur="birincil" onClick={() => listeYaz((l) => cagriCikar(l, m.t0))}>Tamam</Dugme>
            : <Dugme tur="birincil" disabled={m.ustlenmeKaydi !== undefined} onClick={() => ustlen(m)}>{m.ustlenmeKaydi === undefined ? 'Üstlen' : 'Gönderiliyor'}</Dugme>}
          <Dugme simge="x" aria-label="Kapat" onClick={() => listeYaz((l) => cagriCikar(l, m.t0))} />
        </div>
      ))}
    </div>
  );
}
