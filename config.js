// إعدادات الاتصال بمشروع Supabase (Project Settings → API).
// هذان المفتاحان عامّان بطبيعتهما (anon): الأمان قائم على سياسات RLS ودوال قاعدة البيانات، وليس على إخفائهما.
// لا تضع مفتاح service_role هنا أبدًا.
// القيم أدناه لمشروعك «ydoprviwehgczciryrkr» (فرانكفورت). لاستخدام مشروع آخر استبدل القيمتين.
window.PLATFORM_CONFIG = {
  supabaseUrl: 'https://ydoprviwehgczciryrkr.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlkb3Bydml3ZWhnY3pjaXJ5cmtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzODExMDgsImV4cCI6MjExMTk1NzEwOH0.rZHkzAF14aTvV6gdOlidUPYdVIFprbjS8C_Ij-xXFx8',
  // portalUrl: 'https://your-domain.com/portal.html',   // اختياري: إن كانت بوابة ولي الأمر على عنوان مختلف
};
