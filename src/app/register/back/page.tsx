'use client';

// VIORA — registration payment cancelled / back
//   /register/back  -> the payer cancelled the subscription checkout

import Link from 'next/link';
import { XCircle } from 'lucide-react';

export default function RegisterBackPage() {
  return (
    <div className="min-h-screen bg-[#F7F4EF] flex items-center justify-center px-6">
      <div className="bg-white rounded-2xl border border-gray-100 p-10 max-w-md w-full text-center">
        <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-5">
          <XCircle className="text-gray-400" size={34} />
        </div>
        <h1 className="text-2xl font-bold text-[#2B2B2B] mb-3">لم يكتمل الدفع</h1>
        <p className="text-gray-500 leading-relaxed mb-8">
          تم إلغاء عملية الدفع. لا تقلق — بياناتك محفوظة، ويمكنك إكمال الاشتراك في أي وقت.
        </p>
        <div className="flex flex-col gap-3">
          <Link href="/register" className="block w-full py-3 bg-[#C49A6C] text-white rounded-xl font-medium hover:bg-[#A87F50]">
            إعادة المحاولة
          </Link>
          <Link href="/" className="block w-full py-3 bg-gray-100 text-[#2B2B2B] rounded-xl font-medium hover:bg-gray-200">
            العودة للرئيسية
          </Link>
        </div>
      </div>
    </div>
  );
}
