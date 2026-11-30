/* 10. Carga reciente desde el ERP. Solo lee el ERP; escribe en GesdocumentRRHH.
   No publica periodos nuevos ni modifica firmas. */
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
USE GesdocumentRRHH;
GO
IF OBJECT_ID('gd.sp_CargarPlanillasRecientes','P') IS NULL EXEC('CREATE PROCEDURE gd.sp_CargarPlanillasRecientes AS RETURN 0');
GO
ALTER PROCEDURE gd.sp_CargarPlanillasRecientes @Meses int=12, @AnoMes char(6)=NULL
AS
BEGIN
 SET NOCOUNT ON;
 IF @Meses NOT BETWEEN 1 AND 24 THROW 51010,'Meses debe estar entre 1 y 24',1;
 IF @AnoMes IS NOT NULL AND TRY_CONVERT(date,@AnoMes+'01',112) IS NULL THROW 51011,'Periodo no válido',1;
 DECLARE @ls sysname,@bd sysname,@emp char(3),@q nvarchar(max),@sql nvarchar(max),@am char(6),@co char(2),@rc int;
 EXEC gd.sp_ConfiguracionErp @ls OUTPUT,@bd OUTPUT,@emp OUTPUT;
 CREATE TABLE #Periodos(AnoMes char(6),Correlativo char(2));
 SET @q=N'SELECT rem_anomes,rem_correl FROM '+QUOTENAME(@bd)+N'.dbo.MA002101 WHERE emp_codigo='''+@emp+N''' AND id_remune=1';
 IF @AnoMes IS NOT NULL SET @q+=N' AND rem_anomes='''+@AnoMes+N'''';
 ELSE SET @q+=N' AND rem_anomes BETWEEN '''+CONVERT(char(6),DATEADD(month,1-@Meses,GETDATE()),112)+N''' AND '''+CONVERT(char(6),GETDATE(),112)+N'''';
 SET @sql=N'INSERT INTO #Periodos SELECT * FROM OPENQUERY('+QUOTENAME(@ls)+N','''+REPLACE(@q,'''','''''')+N''')';
 EXEC(@sql);
 IF NOT EXISTS(SELECT 1 FROM #Periodos) THROW 51012,'No hay periodos mensuales del ERP en el rango solicitado',1;
 DECLARE periodos CURSOR LOCAL FAST_FORWARD FOR SELECT AnoMes,Correlativo FROM #Periodos ORDER BY AnoMes,Correlativo;
 OPEN periodos; FETCH NEXT FROM periodos INTO @am,@co;
 WHILE @@FETCH_STATUS=0
 BEGIN
   EXEC @rc=gd.sp_CargarPlanilla @AnoMes=@am,@Correlativo=@co,@IdRemuneracion=1;
   IF @rc<>0 BEGIN CLOSE periodos; DEALLOCATE periodos; THROW 51013,'Falló la carga de un periodo; revise el registro de sincronización',1; END;
   FETCH NEXT FROM periodos INTO @am,@co;
 END;
 CLOSE periodos; DEALLOCATE periodos;
 SELECT COUNT(*) AS periodos FROM #Periodos;
END;
GO
