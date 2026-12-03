-- Why a receipt read did not land; the technician copy is keyed on it.
ALTER TABLE "field_purchase" ADD COLUMN "ocr_error_code" TEXT;
