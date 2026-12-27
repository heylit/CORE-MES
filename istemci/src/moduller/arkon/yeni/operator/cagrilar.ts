import type { ArkonDeposu } from '../veri/depo.ts';
import { useEffect } from 'react';
import { acikCagrilar, CAGRI_GERIYE_MS, cagriyiKur, type CagriSatiri } from '../../../../../../arkon/web/src/data/acik-cagri.ts';
import { KAYIT_SONUCU_OLAYI, kayitHali, kayitSonucu } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { bip } from '../cekirdek/ses.ts';
import type { istasyonBul } from '../cekirdek/tesis.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { cagriIletisiHaliYaz, type HizliYanit } from './kurallar.ts';
import type { Cagri, CagriIletisiHali, DurumParcasi, Is } from './tipler.ts';
import type { Pencereler, Say, Yaz } from './operator-ortak.ts';

interface CagrilarGirdisi {
  depo: ArkonDeposu;
  pv: boolean;
  ME: string;
  MACHINE: string;
  ist: ReturnType<typeof istasyonBul>;
  nedenAdiOku: (k: string) => string | null;
  o: Is;
  curMc: () => string | null;
  ovYaz: Yaz<Pencereler | null>;
  segs: DurumParcasi[];
  cagrilar: readonly Cagri[];
  cagrilarYaz: Yaz<readonly Cagri[]>;
  takipYaz: Yaz<number | null>;
  call: Cagri | null;
  cagriYaz: (t0: unknown, f: (c: Cagri) => Cagri) => void;
  callLogYaz: Yaz<{ k: string; ms: number }[]>;
  say: Say;
}

// Yardım çağrıları: açma, hızlı yanıt, kapatma ve kayıttan geri gelen açık çağrı.
export function useCagrilar({
  depo, pv, ME, MACHINE, ist, nedenAdiOku, o, curMc, ovYaz, segs, cagrilar, cagrilarYaz, takipYaz, call, cagriYaz, callLogYaz, say,
}: CagrilarGirdisi) {
  /* çağrı */
  // 15.4: bu istasyonun açık çağrısı kayıttan geri gelir (ekranda yeni çağrı açılmışsa ona dokunulmaz).
  useEffect(() => {
    if (pv) return;
    let canli = true;
    depo.Log.query('calls', { machine: MACHINE, from: Date.now() - CAGRI_GERIYE_MS }).then((rows) => {
      if (!canli) return;
      const acik = acikCagrilar((rows || []) as CagriSatiri[], MACHINE, Date.now()).flatMap((a) => {
        const ekip = CAGRI_EKIPLERI.find((c) => c.k === a.ekip);
        return ekip ? [cagriyiKur(ekip, a) as unknown as Cagri] : [];
      });
      cagrilarYaz((l) => [...l, ...acik.filter((a) => !l.some((c) => c.k === a.k))]);
    }).catch(() => undefined);
    return () => { canli = false; };
  }, []);
  const cagirAc = () => ovYaz('call');
  const cagriAc = (c: Cagri) => { takipYaz(c.t0); ovYaz('calltrack'); };
  const startCall = (c: (typeof CAGRI_EKIPLERI)[number], note?: string) => {
    // Aynı birim ikinci kez çağrılmaz; süren çağrısı açılır.
    const suren = cagrilar.find((x) => x.k === c.k);
    if (suren) { cagriAc(suren); return; }
    bip('call');
    const t0 = Date.now();
    const sonSeg = segs[segs.length - 1];
    const why = note || (kayitHali(o) === 'stopped' && yerel.oku(`lastState:${MACHINE}`) && sonSeg?.n ? nedenAdiOku(sonSeg.n) : null) || null;
    cagrilarYaz((l) => [{ ...c, t0, stage: 0, who: null, note: why, times: [t0], msgs: [{ from: 'sys', text: `${c.l} ekibine iletildi${why ? ` · ${why}` : ''}`, at: t0 }] }, ...l]);
    if (!pv) {
      depo.Bus.send({ type: 'call', k: c.k, l: c.l, machine: MACHINE, wc: ist.wc || null, mc: curMc(), by: ME, t0, note: why, orderNo: o.no });
      void depo.Log.add('calls', { machine: MACHINE, wc: ist.wc || null, mc: curMc(), callId: String(t0), team: c.k, phase: 'open', note: why });
    }
  };
  // Aynı birimin süren çağrısı varsa yeni haber ona ileti olarak gider; iki çağrı açılmaz, haber de kaybolmaz.
  const haberVer = (c: (typeof CAGRI_EKIPLERI)[number], not: string) => {
    const suren = cagrilar.find((x) => x.k === c.k);
    if (suren) { iletiGonder(suren, { text: not }); cagriAc(suren); return; }
    startCall(c, not);
    say(`${c.l} çağrıldı`, 'bell', 'run');
  };
  // Hızlı yanıt operatörün iletisidir; karşı tarafın yanıtı yalnız çağrıyı alan ekrandan gelir. Hâli sunucunun sonucuyla değişir.
  const cagriIletisiYolla = (x: Cagri, m: { cid: string; text: string; sessiz?: boolean }) => {
    const hal = (h: CagriIletisiHali) => cagriYaz(x.t0, (c) => cagriIletisiHaliYaz(c, m.cid, h) ?? c);
    hal('gidiyor');
    if (pv) return;
    void (async () => {
      // Çağrının açılışı kuyruktaysa ileti onu geçmesin: sunucu açılışı olmayan çağrıya iletiyi reddeder.
      if (depo.status().pending) await depo.Server.flush().catch(() => undefined);
      await depo.Log.add('calls', { cid: m.cid, machine: MACHINE, wc: ist.wc || null, mc: curMc(), callId: String(x.t0), team: x.k, phase: 'msg', note: m.text, ...(m.sessiz ? { sessiz: true } : {}) });
      if ((await depo.Log.bekleyenler()).some((b) => b.satir['cid'] === m.cid)) hal('kuyrukta');
    })();
  };
  const iletiGonder = (x: Cagri, ileti: { text: string; sessiz?: boolean }) => {
    const m = { cid: yeniIstekKimligi(), ...ileti };
    cagriYaz(x.t0, (c) => ({ ...c, msgs: [...c.msgs, { from: 'me', at: Date.now(), hal: 'gidiyor', ...m }] }));
    cagriIletisiYolla(x, m);
  };
  const replyCall = (q: HizliYanit) => {
    if (!call) return;
    if (q.close) { endCall(call, q.t); return; }
    iletiGonder(call, { text: q.t, ...(q.sessiz ? { sessiz: true } : {}) });
  };
  useEffect(() => {
    const f = (e: Event) => {
      const s = kayitSonucu((e as CustomEvent).detail);
      if (s) cagrilarYaz((l) => l.map((x) => cagriIletisiHaliYaz(x, s.cid, s.sonuc === 'kesin' ? 'gitti' : 'gitmedi', s.neden) ?? x));
    };
    window.addEventListener(KAYIT_SONUCU_OLAYI, f);
    return () => window.removeEventListener(KAYIT_SONUCU_OLAYI, f);
  }, []);
  const endCall = (x: Cagri, not?: string) => {
    cagrilarYaz((l) => l.filter((c) => c.t0 !== x.t0));
    callLogYaz((l) => [...l, { k: x.k, ms: (x.times[2] || Date.now()) - x.t0 }]);
    if (!pv) {
      void depo.Log.add('calls', { machine: MACHINE, wc: ist.wc || null, callId: String(x.t0), team: x.k, phase: 'done', ...(not ? { note: not } : {}) });
      depo.Bus.send({ type: 'call-done', machine: MACHINE, t0: x.t0, k: x.k });
    }
    ovYaz((o2) => (o2 === 'calltrack' ? null : o2));
    say('Çağrı kapatıldı', 'check', 'run');
  };
  return {
    cagirAc, cagriAc, startCall, haberVer, cagriIletisiYolla, replyCall, endCall,
  };
}
