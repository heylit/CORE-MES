import { useCallback, useEffect, useReducer, useRef } from 'react';
import { notifyManager } from '@tanstack/react-query';

// Hücreler birbiri ardına yazılırken istekler sıraya girer: Enter ve Tab sonraki hücreyi hemen açar, ikinci istek ilkinin cevabını
// beklemeden giderse eski sürümü taşır ve kişi kendi yazdığına "başkası değiştirdi" uyarısı alırdı. Sıradaki iş, güncel veriyle
// yeniden çizildikten sonra işlenir. `uygula` istek göndermediyse null döner; `bekledi`, işin önündeki isteği beklediğini söyler.
export function useYazmaKuyrugu<X>(uygula: (x: X, bekledi: boolean) => Promise<unknown> | null): (x: X) => void {
  const kuyruk = useRef<{ x: X; bekledi: boolean }[]>([]);
  const ucusta = useRef(false);
  const guncel = useRef(uygula);
  const [, ciz] = useReducer((n: number) => n + 1, 0);
  const isle = useCallback(() => {
    while (!ucusta.current) {
      const sirada = kuyruk.current.shift();
      if (sirada === undefined) return;
      const istek = guncel.current(sirada.x, sirada.bekledi);
      if (istek === null) continue;
      ucusta.current = true;
      // Cevabın getirdiği güncel veri ekrana aynı sıradan iner; onun ardına yazılınca sıradaki iş eski sürümü okumaz.
      const bitti = () => { notifyManager.schedule(() => { ucusta.current = false; ciz(); }); };
      void istek.then(bitti, bitti);
    }
  }, []);
  useEffect(() => { guncel.current = uygula; isle(); });
  return useCallback((x: X) => {
    kuyruk.current.push({ x, bekledi: ucusta.current || kuyruk.current.length > 0 });
    isle();
  }, [isle]);
}
