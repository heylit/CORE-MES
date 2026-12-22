import { useEffect, useState, useSyncExternalStore } from 'react';
import { S, bekleyenAbone, silinmeyiBekleyenTalep, yazimSonucu } from '../merkez/store.ts';

// Silme birkaç saniye geri alınabilir ve o sürede sunucuya yazılmaz; liste sunucudan okunduğu için silinen satır burada gizlenir.
// Geri alınınca satır hemen döner; yazılınca (ya da sunucu reddedince) liste yeniden okunana kadar gizli kalır.
export function useSilinenTalepler(tazele: () => Promise<unknown>): ReadonlySet<string> {
  const bekleyen = useSyncExternalStore(bekleyenAbone, silinmeyiBekleyenTalep);
  const [gizli, gizliYaz] = useState<ReadonlySet<string>>(() => new Set(bekleyen === null ? [] : [bekleyen]));
  useEffect(() => {
    if (bekleyen === null) return undefined;
    gizliYaz((o) => new Set([...o, bekleyen]));
    return () => {
      const birak = () => { gizliYaz((o) => new Set([...o].filter((id) => id !== bekleyen))); };
      if (S.requests[bekleyen]) { birak(); return; }
      void yazimSonucu('requests', bekleyen).then(tazele).then(birak, birak);
    };
  }, [bekleyen, tazele]);
  return gizli;
}
