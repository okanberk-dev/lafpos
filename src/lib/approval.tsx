import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { permissionLabel } from '@shared/permissions';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad, PinDots } from '@/components/ui/Numpad';
import { errorMessage } from './api';
import { useApproval } from './approvalStore';
import { useSiteBagli } from './boot';
import { DEMO, demoApprovers } from './demo';
import { useT } from './dil';
import { PinKorumasi } from './okuyucu/PinKorumasi';
import { useEkOnbellekten } from './profilKapisi';
import { toast } from './toast';

export { cancelApproval, withApproval } from './approvalStore';

export function ApprovalHost() {
  const site = useSiteBagli();
  const okuyucu = useEkOnbellekten('magazaSatis');
  const pending = useApproval((s) => s.pending);
  const close = useApproval((s) => s.close);
  const [pin, setPin] = useState('');
  const t = useT();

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
  return (
    <Modal open onClose={cancel} size="sm" title="Yetkili onayı" subtitle={pending.konu ? t(pending.konu) : pending.permission ? permissionLabel(pending.permission, site) : undefined}>
      <div className="space-y-4 p-5">
        <Notice key={pending.attempt} tone={pending.error ? 'danger' : 'warn'} icon={<ShieldCheck />} role={pending.error ? 'alert' : undefined}>
          {pending.error ?? pending.message}. {DEMO ? 'Demoda PIN sorulmaz: onaylayacak kişiyi seçin' : 'Yetkili kişi PIN’ini girsin'}
        </Notice>
        {DEMO ? (
          <div className="grid gap-2">
            {demoApprovers().map((u) => (
              <Button key={u.role} onClick={() => submit(u.pin)}>
                {u.name} onaylasın
              </Button>
            ))}
            <Button variant="ghost" onClick={cancel}>
              Vazgeç
            </Button>
          </div>
        ) : (
          <>
            <PinDots filled={pin.length} className="py-1" />
            {/* Mağazada pencere açıkken okutulan barkod yetkili PIN'i sayılmaz: satış ekranındaki uyarının aynısı. Düzenlenebilir
                satışın üstünde tuşu önce satış ekranının dinleyicisi görür, okutmayı onun kuralı ayırır (algilayici.ts PIN_AYARI) */}
            <PinKorumasi
              etkin={okuyucu}
              onOkutma={() => {
                setPin('');
                toast.warn(t('perakende.pencereAcik'));
              }}
            />
            {/* Giriş ekranıyla tek PIN düzeni: onay tuş takımının son sırasında (⌫ · 0 · Onayla). Kasa bilgisayarında
                PIN klavyeden de girilir; Enter etkin onay tuşuna gider */}
            <Numpad keyboard onKey={(k) => setPin(applyNumpadKey(pin, k, { maxLength: 6 }))} confirm={{ label: 'Onayla', disabled: pin.length < 4, onPress: () => submit() }} />
            <Button variant="ghost" block onClick={cancel}>
              Vazgeç
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}

export { errorMessage };
