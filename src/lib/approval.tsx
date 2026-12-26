import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { VARSAYILAN_DIL } from '@shared/dil';
import { yetkiAdi } from '@shared/profil-ekranlari';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad, PinDots } from '@/components/ui/Numpad';
import { errorMessage } from './api';
import { useApproval } from './approvalStore';
import { useSiteBagli } from './boot';
import { DEMO, demoApprovers } from './demo';
import { useDilDegeri, useT } from './dil';
import { PinKorumasi } from './okuyucu/PinKorumasi';
import { useEkOnbellekten, useProfilOnbellekten } from './profilKapisi';
import { toast } from './toast';

export { cancelApproval, withApproval } from './approvalStore';

export function ApprovalHost() {
  const site = useSiteBagli();
  const okuyucu = useEkOnbellekten('magazaSatis');
  const pending = useApproval((s) => s.pending);
  const close = useApproval((s) => s.close);
  const [pin, setPin] = useState('');
  const t = useT();
  // Pencerenin metinleri ekranın dilinde (KS07); işlemin adı mağazada kafe sözü geçmeden (yalnız Türkçe dışında)
  const dil = useDilDegeri();
  const profil = useProfilOnbellekten();

  // Her soru (ilk ve her yanlış PIN'den sonraki) boş alanla başlar
  useEffect(() => {
    setPin('');
  }, [pending?.attempt]);

  if (!pending) return null;
  const submit = (value = pin) => {
    if (value.length < 4) return;
    pending.resolve(value);
  };
  const cancel = () => {
    pending.resolve(null);
    close();
  };
  // Yetki adı ve konu yoksa onay yalnız patronun PIN'iyle geçer (sunucuda patronOnayi): başka dilde sahibi istenir
  const kimGirsin = !pending.permission && !pending.konu && dil !== VARSAYILAN_DIL ? t('onay.patronGirsin') : t('onay.pinGirsin');
  return (
    <Modal open onClose={cancel} size="sm" title={t('onay.baslik')} subtitle={pending.konu ? t(pending.konu) : pending.permission ? yetkiAdi(pending.permission, dil, site, profil) : undefined}>
      <div className="space-y-4 p-5">
        <Notice key={pending.attempt} tone={pending.error ? 'danger' : 'warn'} icon={<ShieldCheck />} role={pending.error ? 'alert' : undefined}>
          {pending.error ?? pending.message}. {DEMO ? t('onay.demo') : kimGirsin}
        </Notice>
        {pending.ayrinti && <p className="text-center text-sm font-semibold [overflow-wrap:anywhere]">{pending.ayrinti}</p>}
        {DEMO ? (
          <div className="grid gap-2">
            {demoApprovers().map((u) => (
              <Button key={u.role} onClick={() => submit(u.pin)}>
                {t('onay.onaylasin', { ad: u.name })}
              </Button>
            ))}
            <Button variant="ghost" onClick={cancel}>
              {t('ui.vazgec')}
            </Button>
          </div>
        ) : (
          <>
            <PinDots filled={pin.length} className="py-1" />
            {/* Mağazada pencere açıkken okutulan barkod yetkili PIN'i sayılmaz: satış ekranındaki uyarının aynısı. Düzenlenebilir
                satışın üstünde de okutmayı bu korumanın kuralı ayırır, satış ekranının dinleyicisi tuşa dokunmaz (useOkuyucu.ts) */}
            <PinKorumasi
              etkin={okuyucu}
              onOkutma={(o) => {
                // Fiyatı girilmemiş ürünün onayında okutmayı satış ekranı alır (sıraya koyar, tam okunmayanı yeniden okutur): yazılan PIN kalır
                if (pending.okutma) return pending.okutma(o);
                setPin('');
                toast.warn(t('perakende.pencereAcik'));
              }}
            />
            {/* Giriş ekranıyla tek PIN düzeni: onay tuş takımının son sırasında (⌫ · 0 · Onayla). Kasa bilgisayarında
                PIN klavyeden de girilir; Enter etkin onay tuşuna gider */}
            <Numpad keyboard onKey={(k) => setPin(applyNumpadKey(pin, k, { maxLength: 6 }))} confirm={{ label: t('onay.onayla'), disabled: pin.length < 4, onPress: () => submit() }} />
            <Button variant="ghost" block onClick={cancel}>
              {t('ui.vazgec')}
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}

export { errorMessage };
