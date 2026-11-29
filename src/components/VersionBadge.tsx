
import { t, useI18n } from '@/i18n';export default function VersionBadge() {
  useI18n(); // re-render when the language changes
  return (
    <span className="text-xs tracking-wide text-stone-400" title={t('Application version')}>
      v{__APP_VERSION__}
    </span>
  );
}