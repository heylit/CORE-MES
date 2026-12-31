import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { MOTOR_HAZIRLANIYOR } from '../motor.ts';
import type * as MotorModulu from '../motor.ts';
import { ikAc } from '../test-ortak.tsx';

// Motor kurulamazsa (kaynak yok) ekran sifir ya da tahmin yazmaz, "hazirlaniyor" der.
vi.mock('../motor.ts', async (asil) => ({ ...await asil<typeof MotorModulu>(), motorKur: () => null, ikSabitleri: () => null }));

// Rota IkYeni'yi, IkYeni de parçayı tembel yükler; ilk testin findBy beklemesi (1 sn) soğuk dönüşümü de ödemesin diye
// modüller testlerden önce yüklenir.
beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
// Örnek izin 2026'dadır ve liste bu yıl ve sonrasıyla açılır.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T09:00:00') }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('P2 motorsuz', () => {
  it('bakiye ve form "hazırlanıyor" der, sıfır yazmaz', async () => {
    ikAc('/ik/izinler');
    await screen.findByText('Mehmet Deneme');
    fireEvent.click(screen.getByRole('tab', { name: 'Bakiyeler' }));
    expect(await screen.findByText(MOTOR_HAZIRLANIYOR)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'İzin talebi' }));
    expect(within(await screen.findByRole('dialog')).getByText(MOTOR_HAZIRLANIYOR)).toBeTruthy();
  });
});
