import { XCircle } from 'lucide-react';

export default function PaymentBackPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-gray-100 p-10 text-center">
        <XCircle className="mx-auto text-gray-400 mb-4" size={56} />
        <h1 className="text-2xl font-bold text-[#2B2B2B] mb-2">تم إلغاء العملية</h1>
        <p className="text-gray-500">لم يكتمل الدفع. يمكنك المحاولة مرة أخرى من الرابط — VIORA</p>
      </div>
    </div>
  );
}
