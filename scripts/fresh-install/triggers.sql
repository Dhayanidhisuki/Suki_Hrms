-- DML triggers (overlap guards for rate / slab / CTC tables).
-- Generated from database "suki_hrms" on 2026-11-05 by regenerate-snapshot.mjs. Do not edit by hand.
EXEC(N'CREATE   TRIGGER tr_EmployeeCtc_no_overlap
ON [EmployeeCtc]
AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (
    SELECT 1
    FROM inserted i
    JOIN [EmployeeCtc] t
      ON t.employeeId = i.employeeId
      AND t.id <> i.id
      AND t.effectiveFrom < COALESCE(i.effectiveTo, ''9999-12-31T23:59:59'')
      AND i.effectiveFrom < COALESCE(t.effectiveTo, ''9999-12-31T23:59:59'')
  )
  BEGIN
    ROLLBACK TRANSACTION;
    THROW 50005, ''Overlap detected: this employee already has a CTC record with an overlapping effective date range.'', 1;
  END
END;
');
EXEC(N'CREATE   TRIGGER tr_EmployeeSalaryRevision_no_overlap
ON [EmployeeSalaryRevision]
AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (
    SELECT 1
    FROM inserted i
    JOIN [EmployeeSalaryRevision] t
      ON t.employeeId = i.employeeId
      AND t.id <> i.id
      AND t.effectiveFrom < COALESCE(i.effectiveTo, ''9999-12-31T23:59:59'')
      AND i.effectiveFrom < COALESCE(t.effectiveTo, ''9999-12-31T23:59:59'')
  )
  BEGIN
    ROLLBACK TRANSACTION;
    THROW 50004, ''Overlap detected: this employee already has a salary revision with an overlapping effective date range.'', 1;
  END
END;
');
EXEC(N'CREATE   TRIGGER tr_EsiRate_no_overlap
ON [EsiRate]
AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (
    SELECT 1
    FROM inserted i
    JOIN [EsiRate] t
      ON t.code = i.code
      AND t.id <> i.id
      AND t.effectiveFrom < COALESCE(i.effectiveTo, ''9999-12-31T23:59:59'')
      AND i.effectiveFrom < COALESCE(t.effectiveTo, ''9999-12-31T23:59:59'')
  )
  BEGIN
    ROLLBACK TRANSACTION;
    THROW 50003, ''Overlap detected: another EsiRate record with the same code has an overlapping effective date range.'', 1;
  END
END;
');
EXEC(N'CREATE   TRIGGER tr_PfRate_no_overlap
ON [PfRate]
AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (
    SELECT 1
    FROM inserted i
    JOIN [PfRate] t
      ON t.code = i.code
      AND t.id <> i.id
      AND t.effectiveFrom < COALESCE(i.effectiveTo, ''9999-12-31T23:59:59'')
      AND i.effectiveFrom < COALESCE(t.effectiveTo, ''9999-12-31T23:59:59'')
  )
  BEGIN
    ROLLBACK TRANSACTION;
    THROW 50004, ''Overlap detected: another PfRate record with the same code has an overlapping effective date range.'', 1;
  END
END;
');
EXEC(N'CREATE   TRIGGER tr_ProfessionalTaxSlab_no_overlap
ON [ProfessionalTaxSlab]
AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (
    SELECT 1
    FROM inserted i
    JOIN [ProfessionalTaxSlab] t
      ON t.code = i.code
      AND t.id <> i.id
      AND t.effectiveFrom < COALESCE(i.effectiveTo, ''9999-12-31T23:59:59'')
      AND i.effectiveFrom < COALESCE(t.effectiveTo, ''9999-12-31T23:59:59'')
  )
  BEGIN
    ROLLBACK TRANSACTION;
    THROW 50002, ''Overlap detected: another ProfessionalTaxSlab record with the same code has an overlapping effective date range.'', 1;
  END
END;
');
EXEC(N'CREATE   TRIGGER tr_TDSSlab_no_overlap
ON [TDSSlab]
AFTER INSERT, UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (
    SELECT 1
    FROM inserted i
    JOIN [TDSSlab] t
      ON t.code = i.code
      AND t.id <> i.id
      AND t.effectiveFrom < COALESCE(i.effectiveTo, ''9999-12-31T23:59:59'')
      AND i.effectiveFrom < COALESCE(t.effectiveTo, ''9999-12-31T23:59:59'')
  )
  BEGIN
    ROLLBACK TRANSACTION;
    THROW 50001, ''Overlap detected: another TDSSlab record with the same code has an overlapping effective date range.'', 1;
  END
END;
');
