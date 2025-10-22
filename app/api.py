# app/api.py
from fastapi import FastAPI, Request, HTTPException, Form, File, UploadFile
from fastapi.responses import JSONResponse, FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pathlib import Path
from typing import Optional
from docx import Document
from datetime import date
import tempfile
import os
from openpyxl import Workbook, load_workbook
from openpyxl.styles import PatternFill
from openpyxl.styles.colors import Color
from io import BytesIO
from reportlab.pdfgen import canvas
from .models import store

BASE_DIR = Path(__file__).resolve().parent

app = FastAPI()

# --- Middleware для отключения кэша JS/CSS ---
@app.middleware("http")
async def no_cache_static(request: Request, call_next):
    response = await call_next(request)
    # Проверяем, что это файл из /static и js или css
    if request.url.path.startswith("/static/") and (request.url.path.endswith(".js") or request.url.path.endswith(".css")):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response

# mount static folder (maps to /static/...)
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))

@app.get("/")
def index(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})

# ---- Categories ----
@app.get("/api/categories")
def get_categories():
    return JSONResponse(store.list_categories())

@app.post("/api/categories")
async def post_category(name: str = Form(...), color: str = Form(...)):
    if not name:
        raise HTTPException(400, "Name required")
    c = store.create_category(name=name, color=color)
    return JSONResponse(c)

@app.put("/api/categories/{cat_id}")
async def put_category(cat_id: str, name: Optional[str] = Form(None), color: Optional[str] = Form(None)):
    updated = store.update_category(cat_id, name=name, color=color)
    if not updated:
        raise HTTPException(404, "Category not found")
    return JSONResponse(updated)

@app.delete("/api/categories/{cat_id}")
def delete_category(cat_id: str):
    store.delete_category(cat_id)
    return JSONResponse({"ok": True})

# ---- Tasks ----
@app.get("/api/tasks")
def get_tasks():
    return JSONResponse(store.list_tasks())

# POST Task
@app.post("/api/tasks")
async def post_task(
    title: str = Form(...),
    description: str = Form(""),
    project: str = Form(""),
    priority: str = Form("Low"),
    owner: str = Form(""),
    category_id: Optional[str] = Form(None),
    date: Optional[str] = Form(None),
    status: str = Form("Не начата")   # <-- добавляем статус
):
    if not title:
        raise HTTPException(400, "Title required")
    t = store.create_task(title=title, description=description, project=project,
                          priority=priority, owner=owner, category_id=category_id, date=date,
                          status=status)  # <-- передаём в store
    return JSONResponse(t)


# PUT Task
@app.put("/api/tasks/{task_id}")
async def put_task(
    task_id: str,
    title: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    project: Optional[str] = Form(None),
    priority: Optional[str] = Form(None),
    owner: Optional[str] = Form(None),
    category_id: Optional[str] = Form(None),
    date: Optional[str] = Form(None),
    status: Optional[str] = Form(None)   # <-- добавили
):
    updated = store.update_task(
        task_id,
        title=title,
        description=description,
        project=project,
        priority=priority,
        owner=owner,
        category_id=category_id,
        date=date,
        status=status  # <-- передаём сюда
    )
    if not updated:
        raise HTTPException(404, "Task not found")
    return JSONResponse(updated)

@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: str):
    store.delete_task(task_id)
    return JSONResponse({"ok": True})

@app.get("/api/report_docx/{task_id}")
def generate_task_docx(task_id: str, status: str = "В процессе"):
    # --- 1️⃣ Получаем задачу из store ---
    tasks = store.list_tasks()
    task = next((t for t in tasks if str(t["id"]) == str(task_id)), None)
    if not task:
        raise HTTPException(404, "Задача не найдена")

    # --- 2️⃣ Все задачи того же проекта ---
    project_name = task.get("project") or ""
    same_project_tasks = [t for t in tasks if (t.get("project") or "") == project_name]

    total_tasks = len(same_project_tasks)

    # --- 3️⃣ Категория ---
    category_name = ""
    if task.get("category_id"):
        for c in store.list_categories():
            if str(c["id"]) == str(task["category_id"]):
                category_name = c.get("name", "")
                break

    # --- 4️⃣ Открываем шаблон ---
    template_path = BASE_DIR / "static" / "task_report_template.docx"
    if not os.path.exists(template_path):
        raise HTTPException(404, "Шаблон DOCX не найден")

    doc = Document(template_path)

    # --- 5️⃣ Подставляем данные в верхние поля ---
    today_str = date.today().strftime("%Y-%m-%d")

    for p in doc.paragraphs:
        p.text = (p.text
            .replace("{{project_name}}", project_name)
            .replace("{{report_date}}", today_str)
            .replace("{{total_tasks}}", str(total_tasks))

        )

    # --- 6️⃣ Ищем таблицу с задачей и вставляем значения ---
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                if "{{n}}" in cell.text:
                    cell.text = str(task["id"])
                elif "{{task_name}}" in cell.text:
                    cell.text = task.get("title") or ""
                elif "{{priority}}" in cell.text:
                    cell.text = task.get("priority") or ""
                elif "{{date}}" in cell.text:
                    cell.text = task.get("date") or ""
                elif "{{owner}}" in cell.text:
                    cell.text = task.get("owner") or ""
                elif "{{category}}" in cell.text:
                    cell.text = category_name
                elif "{{status}}" in cell.text:
                    cell.text = status

    # --- 7️⃣ Сохраняем временный файл и отдаём пользователю ---
    tmp_path = tempfile.mktemp(suffix=".docx")
    doc.save(tmp_path)

    return FileResponse(
        tmp_path,
        filename=f"report_task_{task_id}.docx",
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )

@app.get("/api/export_xlsx")
def export_xlsx():
    # Получаем данные
    cats = store.list_categories()
    tasks = store.list_tasks()

    wb = Workbook()
    # --- Categories sheet ---
    ws_c = wb.active
    ws_c.title = "Categories"
    ws_c.append(["id", "name", "color"])
    for c in cats:
        row = [c.get("id"), c.get("name"), c.get("color")]
        ws_c.append(row)
    # закрасим цвет колонки color (для удобства) по каждой строке
    for row in ws_c.iter_rows(min_row=2, min_col=3, max_col=3):
        cell = row[0]
        hexc = (cell.value or "").lstrip('#')
        if len(hexc) == 6:
            try:
                cell.fill = PatternFill(start_color=hexc.upper(), end_color=hexc.upper(), fill_type="solid")
            except Exception:
                pass

    # --- Tasks sheet ---
    ws_t = wb.create_sheet("Tasks")
    headers = ["id","title","description","project","priority","date","owner","category_id","category_name","status","created_at"]
    ws_t.append(headers)
    for t in tasks:
        cat_name = ""
        if t.get("category_id"):
            c = next((x for x in cats if str(x.get("id"))==str(t.get("category_id"))), None)
            if c: cat_name = c.get("name","")
        row = [
            t.get("id"),
            t.get("title"),
            t.get("description") or "",
            t.get("project") or "",
            t.get("priority") or "",
            t.get("date") or "",
            t.get("owner") or "",
            t.get("category_id") or "",
            cat_name,
            t.get("status") or "",
            t.get("created_at") or ""
        ]
        ws_t.append(row)

    # Сохранение в память и отдача
    bio = BytesIO()
    wb.save(bio)
    bio.seek(0)
    fname = f"tasks_export_{date.today().isoformat()}.xlsx"
    return StreamingResponse(bio, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f'attachment; filename="{fname}"'})

@app.post("/api/import_xlsx")
def import_xlsx(file: UploadFile = File(...)):
    if not file.filename.endswith((".xlsx", ".xlsm", ".xltx", ".xltm")):
        raise HTTPException(400, "Требуется xlsx файл")

    wb = load_workbook(filename=BytesIO(file.file.read()), data_only=True)

    # --- Парсим категории (если есть лист) ---
    categories_sheet = wb["Categories"] if "Categories" in wb.sheetnames else None
    imported_categories = []
    if categories_sheet:
        # ожидаем: id | name | color
        rows = list(categories_sheet.iter_rows(values_only=True))
        if len(rows) >= 1:
            header = rows[0]
            for r in rows[1:]:
                if not r or not any(r): continue
                # в файле может быть пустое id — в таком случае создаём категории по name
                _, name, color = (r + (None, None, None))[:3]
                if not name: continue
                # ищем в store по имени
                existing = next((c for c in store.list_categories() if (c.get("name") or "").strip().lower() == str(name).strip().lower()), None)
                if existing:
                    # если есть, возможно обновим цвет? (не меняем автоматом) — пропустим
                    imported_categories.append(existing)
                else:
                    # создаём категорию в store с двумя аргументами
                    final_color = str(color) if color else "#cccccc"
                    newc = store.create_category(str(name), final_color)
                    imported_categories.append(newc)

    # --- Парсим задачи ---
    tasks_sheet = wb["Tasks"] if "Tasks" in wb.sheetnames else None
    if not tasks_sheet:
        return JSONResponse({"added":0, "skipped":0, "msg":"Нет листа Tasks в файле"}, status_code=400)

    rows = list(tasks_sheet.iter_rows(values_only=True))
    if len(rows) < 1:
        return JSONResponse({"added":0, "skipped":0, "msg":"Пустой лист Tasks"})

    header = [h.lower() if h else "" for h in rows[0]]
    col_index = {name: idx for idx, name in enumerate(header)}

    added = 0
    skipped = 0
    existing_tasks = store.list_tasks()

    def normalize_task_dict(d):
        # приведение к строкам/трима для сравнения
        return {k: (str(v).strip() if v is not None else "") for k,v in d.items()}

    for r in rows[1:]:
        if not r or not any(r): continue
        # считываем поля по именам колонок (если их нет — берём по позициям)
        def get_col(name, default=""):
            return r[col_index[name]] if name in col_index and col_index[name] < len(r) else default

        title = get_col("title", "")
        if not title:
            # пропускаем задачи без названия
            continue
        descr = get_col("description", "")
        project = get_col("project", "")
        priority = get_col("priority", "")
        date_val = get_col("date", "")  # оставляем как есть
        owner = get_col("owner", "")
        category_name = get_col("category_name", "") or get_col("category", "")
        status = get_col("status", "")

        # Найдём/создадим категорию
        cat_obj = None
        if category_name:
            cat_obj = next(
                (c for c in store.list_categories() if
                 (c.get("name") or "").strip().lower() == str(category_name).strip().lower()),
                None
            )
            if not cat_obj:
                # пробуем найти цвет в листе Categories
                incoming_color = None
                if categories_sheet:
                    for row_c in categories_sheet.iter_rows(values_only=True):
                        if row_c and len(row_c) >= 2 and row_c[1] and str(row_c[1]).strip().lower() == str(
                                category_name).strip().lower():
                            incoming_color = row_c[2] if len(row_c) > 2 else None
                            break

                # нормализуем цвет (HEX или имя CSS)
                def normalize_color(color):
                    if not color:
                        return "#cccccc"
                    color = str(color).strip()
                    if color.startswith("#") and len(color) == 7:
                        return color.lower()
                    if color.isalpha():
                        return color.lower()
                    return "#cccccc"

                final_color = normalize_color(incoming_color)

                # вызываем create_category с двумя аргументами
                cat_obj = store.create_category(str(category_name), final_color)

        category_id = cat_obj.get("id") if cat_obj else None

        # Сформируем временный dict для сравнения
        candidate = {
            "title": title,
            "description": descr or "",
            "project": project or "",
            "priority": priority or "",
            "date": date_val or "",
            "owner": owner or "",
            "category_id": str(category_id) if category_id is not None else "",
            "status": status or ""
        }

        # Проверка на дубль: полное совпадение по ключевым полям (title, project, date, owner, category_id, priority, description)
        def is_same(a, b):
            keys = ["title","description","project","priority","date","owner","category_id","status"]
            for k in keys:
                if (str(a.get(k) or "")).strip() != (str(b.get(k) or "")).strip():
                    return False
            return True

        duplicate = any(is_same(candidate, {
            "title": t.get("title",""),
            "description": t.get("description",""),
            "project": t.get("project",""),
            "priority": t.get("priority",""),
            "date": t.get("date",""),
            "owner": t.get("owner",""),
            "category_id": str(t.get("category_id") or ""),
            "status": t.get("status","")
        }) for t in existing_tasks)

        if duplicate:
            skipped += 1
            continue

        # Создаём задачу в store
        new_task_payload = {
            "title": title,
            "description": descr or "",
            "project": project or "",
            "priority": priority or "",
            "date": date_val or "",
            "owner": owner or "",
            "category_id": category_id,
            "status": status or ""
        }
        store.create_task(new_task_payload)
        added += 1
        # обновим existing_tasks чтобы последующие проверки учитывали только что добавленные
        existing_tasks = store.list_tasks()

    return {"added": added, "skipped": skipped}

@app.get("/api/report_pdf/{task_id}")
def generate_task_pdf(task_id: str):
    tasks = store.list_tasks()
    task = next((t for t in tasks if str(t["id"]) == str(task_id)), None)
    if not task:
        raise HTTPException(404, "Задача не найдена")

    tmp_path = tempfile.mktemp(suffix=".pdf")
    c = canvas.Canvas(tmp_path)
    c.setFont("Helvetica", 12)
    c.drawString(50, 800, f"Отчёт по задаче #{task_id}")
    c.drawString(50, 780, f"Название: {task.get('title', '')}")
    c.drawString(50, 760, f"Приоритет: {task.get('priority', '')}")
    c.drawString(50, 740, f"Проект: {task.get('project', '')}")
    c.drawString(50, 720, f"Статус: {task.get('status', '')}")
    c.save()

    return FileResponse(
        tmp_path,
        filename=f"report_task_{task_id}.pdf",
        media_type="application/pdf"
    )
