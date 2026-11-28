@echo off
chcp 65001 >nul
set /p MSG="Введите коммит (например, feat: add lattice math): "
call npm test -- --passWithNoTests || exit /b 1
call npm run build || exit /b 1
git add .
git commit -m "%MSG%"
git push origin main
echo Готово! GitHub Actions обновит сайт и документацию через ~1 минуту.
pause