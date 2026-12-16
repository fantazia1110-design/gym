import { ChevronDown, Pencil } from 'lucide-react';
import { Button } from './button';

export function EditMenu({ locale }: { locale: 'ar' | 'en' }) {
  const isArabic = locale === 'ar';
  const openMenu = () => {
    const open = window.gym?.edit?.open;
    if (open) void open().catch(() => undefined);
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-haspopup="menu"
      aria-label={isArabic ? 'قائمة التحرير' : 'Edit menu'}
      title={isArabic ? 'أوامر التحرير' : 'Editing commands'}
      onClick={openMenu}
    >
      <Pencil aria-hidden="true" className="size-3.5" />
      <span>{isArabic ? 'تحرير' : 'Edit'}</span>
      <ChevronDown aria-hidden="true" className="size-3.5" />
    </Button>
  );
}
