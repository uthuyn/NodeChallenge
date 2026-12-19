-- CreateTable
CREATE TABLE "cat_service_type" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "required_skill_code" VARCHAR(40) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cat_service_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cus_customer" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254),
    "phone" VARCHAR(30),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cus_customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cus_vehicle" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "vin" CHAR(17) NOT NULL,
    "make" VARCHAR(50) NOT NULL,
    "model" VARCHAR(50) NOT NULL,
    "year" INTEGER NOT NULL,
    "registration" VARCHAR(20),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cus_vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dlr_dealership" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL,
    "opening_hours" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dlr_dealership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sch_appointment" (
    "id" UUID NOT NULL,
    "dealership_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "service_type_id" UUID NOT NULL,
    "technician_id" UUID NOT NULL,
    "service_bay_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'confirmed',
    "cancel_reason" VARCHAR(250),
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "sch_appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wks_skill" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "wks_skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wks_technician" (
    "id" UUID NOT NULL,
    "dealership_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "wks_technician_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wks_technician_skill" (
    "technician_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,

    CONSTRAINT "wks_technician_skill_pkey" PRIMARY KEY ("technician_id","skill_id")
);

-- CreateTable
CREATE TABLE "wks_service_bay" (
    "id" UUID NOT NULL,
    "dealership_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "wks_service_bay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cat_service_type_code_key" ON "cat_service_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "cus_vehicle_vin_key" ON "cus_vehicle"("vin");

-- CreateIndex
CREATE INDEX "cus_vehicle_customer_id_id_idx" ON "cus_vehicle"("customer_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dlr_dealership_code_key" ON "dlr_dealership"("code");

-- CreateIndex
CREATE INDEX "sch_appointment_dealership_id_start_at_id_idx" ON "sch_appointment"("dealership_id", "start_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "wks_skill_code_key" ON "wks_skill"("code");

-- CreateIndex
CREATE INDEX "wks_technician_dealership_id_is_active_id_idx" ON "wks_technician"("dealership_id", "is_active", "id");

-- CreateIndex
CREATE INDEX "wks_technician_skill_skill_id_idx" ON "wks_technician_skill"("skill_id");

-- CreateIndex
CREATE INDEX "wks_service_bay_dealership_id_is_active_id_idx" ON "wks_service_bay"("dealership_id", "is_active", "id");

-- CreateIndex
CREATE UNIQUE INDEX "wks_service_bay_dealership_id_name_key" ON "wks_service_bay"("dealership_id", "name");

-- AddForeignKey
ALTER TABLE "cus_vehicle" ADD CONSTRAINT "cus_vehicle_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "cus_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wks_technician_skill" ADD CONSTRAINT "wks_technician_skill_technician_id_fkey" FOREIGN KEY ("technician_id") REFERENCES "wks_technician"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wks_technician_skill" ADD CONSTRAINT "wks_technician_skill_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "wks_skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
