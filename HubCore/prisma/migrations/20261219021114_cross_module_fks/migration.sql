-- CreateIndex
CREATE INDEX "cat_service_type_required_skill_code_idx" ON "cat_service_type"("required_skill_code");

-- CreateIndex
CREATE INDEX "sch_appointment_customer_id_idx" ON "sch_appointment"("customer_id");

-- CreateIndex
CREATE INDEX "sch_appointment_vehicle_id_idx" ON "sch_appointment"("vehicle_id");

-- CreateIndex
CREATE INDEX "sch_appointment_service_type_id_idx" ON "sch_appointment"("service_type_id");

-- AddForeignKey
ALTER TABLE "cat_service_type" ADD CONSTRAINT "cat_service_type_required_skill_code_fkey" FOREIGN KEY ("required_skill_code") REFERENCES "wks_skill"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_appointment" ADD CONSTRAINT "sch_appointment_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dlr_dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_appointment" ADD CONSTRAINT "sch_appointment_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "cus_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_appointment" ADD CONSTRAINT "sch_appointment_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "cus_vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_appointment" ADD CONSTRAINT "sch_appointment_service_type_id_fkey" FOREIGN KEY ("service_type_id") REFERENCES "cat_service_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_appointment" ADD CONSTRAINT "sch_appointment_technician_id_fkey" FOREIGN KEY ("technician_id") REFERENCES "wks_technician"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_appointment" ADD CONSTRAINT "sch_appointment_service_bay_id_fkey" FOREIGN KEY ("service_bay_id") REFERENCES "wks_service_bay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wks_technician" ADD CONSTRAINT "wks_technician_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dlr_dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wks_service_bay" ADD CONSTRAINT "wks_service_bay_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dlr_dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
