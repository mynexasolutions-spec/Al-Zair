import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { GuestOrderTracking } from '@/components/orders/GuestOrderTracking';

export const dynamic = 'force-dynamic';

type TrackOrderPageProps = {
  searchParams?: {
    order?: string | string[];
    token?: string | string[];
  };
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || '' : value || '';
}

export default function TrackOrderPage({ searchParams }: TrackOrderPageProps) {
  return (
    <main className="overflow-hidden bg-[#f5f0e7] text-[#171513]">
      <Header />
      <div className="h-[72px] sm:h-20 lg:h-[88px] bg-[#0d0d0b]" />
      <GuestOrderTracking
        initialOrderNumber={firstParam(searchParams?.order)}
        initialToken={firstParam(searchParams?.token)}
      />
      <Footer />
    </main>
  );
}
