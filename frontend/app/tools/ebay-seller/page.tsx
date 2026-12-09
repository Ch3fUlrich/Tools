import ToolPage from '@/components/tools/ToolPage';
import EbaySellerTool from '@/components/tools/ebay/EbaySellerTool';

export default function EbaySellerPage() {
  return (
    <ToolPage
      title="eBay Seller Studio"
      titleKey="tools.ebaySeller.title"
      description="Detect items from photos with AI, preview listing cards, validate against eBay rules, export Seller Hub CSVs, or publish via API."
      descriptionKey="tools.ebaySeller.description"
      emoji="🏷️"
      gradientFrom="from-sky-400"
      gradientTo="to-indigo-500"
    >
      <EbaySellerTool />
    </ToolPage>
  );
}
