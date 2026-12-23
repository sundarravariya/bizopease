import AiSettings from '../AiSettings';
import { PageHeader } from '../../ui/Page';

// Keys and models serve every part of bizopease (listings, claims, the assistant), so they live in Settings.
export default function AiSettingsPage() {
  return (
    <div className="grid gap-5 max-w-3xl">
      <PageHeader eyebrow="Settings" title="AI keys and models" />
      <AiSettings />
    </div>
  );
}
