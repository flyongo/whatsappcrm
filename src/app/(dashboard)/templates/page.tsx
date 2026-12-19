'use client';

import { TemplateManager } from '@/components/settings/template-manager';
import { TemplateLibraryGallery } from '@/components/settings/template-library-gallery';

export default function TemplatesPage() {
  return (
    <div className="animate-in fade-in-50 slide-in-from-bottom-2 space-y-8 duration-200">
      <TemplateManager />
      <TemplateLibraryGallery />
    </div>
  );
}
