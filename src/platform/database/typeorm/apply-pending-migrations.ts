import { DataSource } from 'typeorm';
import { AtelierCatalogAndOsItemFields1760000024000 } from './migrations/1760000024000-atelier-catalog-and-os-item-fields';
import { ServiceOrderPromisedDeliveryTime1760000023000 } from './migrations/1760000023000-service-order-promised-delivery-time';
import { ServiceOrderBags1760000025000 } from './migrations/1760000025000-service-order-bags';
import { ServiceOrderActualDeliveryTime1760000026000 } from './migrations/1760000026000-service-order-actual-delivery-time';
import { ServiceOrderBagClosed1760000027000 } from './migrations/1760000027000-service-order-bag-closed';
import { ServiceOrderItemEquipment1760000028000 } from './migrations/1760000028000-service-order-item-equipment';
import { ServiceOrderQualityStatus1760000029000 } from './migrations/1760000029000-service-order-quality-status';
import { ServiceOrderFloorStatus1760000030000 } from './migrations/1760000030000-service-order-floor-status';
import { ServiceOrderClientReturn1760000031000 } from './migrations/1760000031000-service-order-client-return';
import { ServiceOrderProof1760000032000 } from './migrations/1760000032000-service-order-proof';
import { ServiceOrderProofNotes1760000033000 } from './migrations/1760000033000-service-order-proof-notes';
import { ServiceOrderPickup1760000034000 } from './migrations/1760000034000-service-order-pickup';
import { ServiceOrderPublicToken1760000035000 } from './migrations/1760000035000-service-order-public-token';
import { ServiceOrderApproval1760000036000 } from './migrations/1760000036000-service-order-approval';
import { GarmentProductServices1760000037000 } from './migrations/1760000037000-garment-product-services';
import { OsProcessSuffixes1760000038000 } from './migrations/1760000038000-os-process-suffixes';
import { ServiceOrderItemTimeMinutes1760000039000 } from './migrations/1760000039000-service-order-item-time-minutes';
import { CompanyMinuteRates1760000040000 } from './migrations/1760000040000-company-minute-rates';
import { PaymentProviderConfigs1760000041000 } from './migrations/1760000041000-payment-provider-configs';
import { PaymentTerminals1760000042000 } from './migrations/1760000042000-payment-terminals';
import { PaymentRecordPendingStatus1760000043000 } from './migrations/1760000043000-payment-record-pending-status';
import { PaymentRecordCardFields1760000044000 } from './migrations/1760000044000-payment-record-card-fields';
import { PaymentGroupChargeAndModality1760000045000 } from './migrations/1760000045000-payment-group-charge-and-modality';
import { PaymentManualReason1760000046000 } from './migrations/1760000046000-payment-manual-reason';
import { PaymentReversal1760000047000 } from './migrations/1760000047000-payment-reversal';
import { WorkGroups1760000048000 } from './migrations/1760000048000-work-groups';
import { PaymentMachineWait1760000049000 } from './migrations/1760000049000-payment-machine-wait';
import { FloorSchedule1760000050000 } from './migrations/1760000050000-floor-schedule';
import { FloorCollaborators1760000051000 } from './migrations/1760000051000-floor-collaborators';
import { FloorSchedulePeriods1760000052000 } from './migrations/1760000052000-floor-schedule-periods';
import { Whatsapp1760000053000 } from './migrations/1760000053000-whatsapp';
import { EmailSettings1760000054000 } from './migrations/1760000054000-email-settings';
import { ServiceOrderRelease1760000055000 } from './migrations/1760000055000-service-order-release';
import { DashboardParameters1760000057000 } from './migrations/1760000057000-dashboard-parameters';
import { IntegrationRuns1760000059000 } from './migrations/1760000059000-integration-runs';
import { FloorDiaryVersion1760000056000 } from './migrations/1760000056000-floor-diary-version';
import { FloorItemFinish1760000060000 } from './migrations/1760000060000-floor-item-finish';
import { FiscalModule1760000061000 } from './migrations/1760000061000-fiscal-module';
import { BrandImages1760000062000 } from './migrations/1760000062000-brand-images';
import { PrivacyCycle1760000063000 } from './migrations/1760000063000-privacy-cycle';
import { MessagingChannels1760000064000 } from './migrations/1760000064000-messaging-channels';
import { OnboardingRegistrations1760000065000 } from './migrations/1760000065000-onboarding-registrations';
import { OsItemModelSerial1760000066000 } from './migrations/1760000066000-os-item-model-serial';
import { FloorDisplayCodes1760000067000 } from './migrations/1760000067000-floor-display-codes';
import { ExpeditionRoom1760000068000 } from './migrations/1760000068000-expedition-room';
import { MachinePartnership1760000069000 } from './migrations/1760000069000-machine-partnership';
import { StockModule1760000070000 } from './migrations/1760000070000-stock-module';
import { CnpjProfile1760000071000 } from './migrations/1760000071000-cnpj-profile';
import { FinanceLedger1760000072000 } from './migrations/1760000072000-finance-ledger';
import { FinanceReconciliation1760000073000 } from './migrations/1760000073000-finance-reconciliation';
import { SaasCheckout1760000074000 } from './migrations/1760000074000-saas-checkout';
import { SaasTrial1760000075000 } from './migrations/1760000075000-saas-trial';

export async function applyPendingMigrations(dataSource: DataSource): Promise<void> {
  if (typeof dataSource.runMigrations === 'function') {
    try {
      await dataSource.runMigrations();
    } catch {
      // Se o TypeORM não achar o arquivo da migração, o reparo abaixo ainda cria as colunas.
    }
  }

  await ensureAtelierOsSchema(dataSource);
}

export async function ensureAtelierOsSchema(dataSource: DataSource): Promise<void> {
  const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await new FloorSchedule1760000050000().up(queryRunner);
      await new FloorCollaborators1760000051000().up(queryRunner);
      await new FloorSchedulePeriods1760000052000().up(queryRunner);
      await new Whatsapp1760000053000().up(queryRunner);
      await new EmailSettings1760000054000().up(queryRunner);
      await new ServiceOrderRelease1760000055000().up(queryRunner);
      await new FloorDiaryVersion1760000056000().up(queryRunner);
      await new FloorItemFinish1760000060000().up(queryRunner);
      await new FiscalModule1760000061000().up(queryRunner);
      await new BrandImages1760000062000().up(queryRunner);
      await new PrivacyCycle1760000063000().up(queryRunner);
      await new MessagingChannels1760000064000().up(queryRunner);
      await new OnboardingRegistrations1760000065000().up(queryRunner);
      await new OsItemModelSerial1760000066000().up(queryRunner);
      await new FloorDisplayCodes1760000067000().up(queryRunner);
      await new ExpeditionRoom1760000068000().up(queryRunner);
      await new MachinePartnership1760000069000().up(queryRunner);
      await new StockModule1760000070000().up(queryRunner);
      await new CnpjProfile1760000071000().up(queryRunner);
      await new FinanceLedger1760000072000().up(queryRunner);
      await new FinanceReconciliation1760000073000().up(queryRunner);
      await new SaasCheckout1760000074000().up(queryRunner);
      await new SaasTrial1760000075000().up(queryRunner);
      await new DashboardParameters1760000057000().up(queryRunner);
      await new IntegrationRuns1760000059000().up(queryRunner);
      await new PaymentMachineWait1760000049000().up(queryRunner);
      await new PaymentManualReason1760000046000().up(queryRunner);
      await new PaymentReversal1760000047000().up(queryRunner);
      await new WorkGroups1760000048000().up(queryRunner);
      await new ServiceOrderPromisedDeliveryTime1760000023000().up(queryRunner);
    await new AtelierCatalogAndOsItemFields1760000024000().up(queryRunner);
    await new ServiceOrderBags1760000025000().up(queryRunner);
    await new ServiceOrderActualDeliveryTime1760000026000().up(queryRunner);
    await new ServiceOrderBagClosed1760000027000().up(queryRunner);
    await new ServiceOrderItemEquipment1760000028000().up(queryRunner);
    await new ServiceOrderQualityStatus1760000029000().up(queryRunner);
    await new ServiceOrderFloorStatus1760000030000().up(queryRunner);
    await new ServiceOrderClientReturn1760000031000().up(queryRunner);
    await new ServiceOrderProof1760000032000().up(queryRunner);
    await new ServiceOrderProofNotes1760000033000().up(queryRunner);
    await new ServiceOrderPickup1760000034000().up(queryRunner);
    await new ServiceOrderPublicToken1760000035000().up(queryRunner);
    await new ServiceOrderApproval1760000036000().up(queryRunner);
    await new GarmentProductServices1760000037000().up(queryRunner);
    await new OsProcessSuffixes1760000038000().up(queryRunner);
    await new ServiceOrderItemTimeMinutes1760000039000().up(queryRunner);
    await new CompanyMinuteRates1760000040000().up(queryRunner);
    await new PaymentProviderConfigs1760000041000().up(queryRunner);
    await new PaymentTerminals1760000042000().up(queryRunner);
    await new PaymentRecordPendingStatus1760000043000().up(queryRunner);
    await new PaymentRecordCardFields1760000044000().up(queryRunner);
    await new PaymentGroupChargeAndModality1760000045000().up(queryRunner);
  } finally {
    await queryRunner.release();
  }
}
