import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { PurchaseOrderDetail } from './entities/purchase-order-detail.entity';
import { PurchaseReceiptDetail } from './entities/purchase-receipt-detail.entity';
import { PurchaseReceipt } from './entities/purchase-receipt.entity';
import { SupplierAccountMovement } from './entities/supplier-account-movement.entity';
import { Supplier } from './entities/supplier.entity';
import { PurchasesService } from './purchases.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Supplier,
      PurchaseOrder,
      PurchaseOrderDetail,
      PurchaseReceipt,
      PurchaseReceiptDetail,
      SupplierAccountMovement,
    ]),
  ],
  providers: [PurchasesService],
  exports: [PurchasesService],
})
export class PurchasesModule {}
