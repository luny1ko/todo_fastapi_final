// app/static/js/app.js
let categories = [];
let tasks = [];
let projects = [];
let activeCategory = null;
let currentView = "list"; // list|cards|calendar
let currentYear = new Date().getFullYear();
let currentMonth = new Date().getMonth();
let calendarMode = "days"; // days | months | years

let filterState = { from: null, to: null, priority: "", project: "", owner: "", nodate: false, overdue: false };

// ---------- UTIL ----------
async function fetchData() {
  try {
    const [catsResp, tasksResp] = await Promise.all([
      fetch('/api/categories'),
      fetch('/api/tasks')
    ]);
    categories = await catsResp.json();
    tasks = await tasksResp.json();
  } catch (err) {
    console.error("fetchData error", err);
    categories = []; tasks = [];
  }
}

async function generateProjectPDF(projectName) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF();

  // === Добавляем кириллический шрифт Roboto ===
  pdf.addFileToVFS("Roboto-Regular.ttf", RobotoRegular);
  pdf.addFont("Roboto-Regular.ttf", "Roboto", "normal");
  pdf.setFont("Roboto", "normal");

  // --- Данные проекта ---
  const projTasks = tasks.filter(t => (t.project || '').toLowerCase() === projectName.toLowerCase());
  const total = projTasks.length;
  const done = projTasks.filter(t => t.status === 'Выполнена').length;
  const inProgress = projTasks.filter(t => t.status === 'В процессе').length;
  const notStarted = projTasks.filter(t => t.status === 'Не начата').length;

  // --- Заголовок ---
  pdf.setFontSize(20);
  pdf.text(`Отчёт по проекту "${projectName}"`, 20, 25);
  pdf.setFontSize(10);
  pdf.text(`Дата: ${new Date().toLocaleDateString()}`, 20, 35);

  // --- Статистика ---
  pdf.setFontSize(12);
  pdf.text(`Всего задач: ${total}`, 20, 50);
  pdf.text(`Выполнено: ${done}`, 20, 60);
  pdf.text(`В процессе: ${inProgress}`, 20, 70);
  pdf.text(`Не начато: ${notStarted}`, 20, 80);

  // --- Круговая диаграмма ---
  if (total > 0) {
    const centerX = 150;
    const centerY = 65;
    const radius = 25;

    const angles = {
      done: (done / total) * 2 * Math.PI,
      inProgress: (inProgress / total) * 2 * Math.PI,
      notStarted: (notStarted / total) * 2 * Math.PI
    };

    let startAngle = 0;

    const drawSlice = (color, angle) => {
      if (angle <= 0) return;
      pdf.setFillColor(...color);
      pdf.moveTo(centerX, centerY);
      const steps = 50;
      for (let i = 0; i <= steps; i++) {
        const theta = startAngle + (angle * i) / steps;
        const x = centerX + radius * Math.cos(theta);
        const y = centerY + radius * Math.sin(theta);
        pdf.lineTo(x, y);
      }
      pdf.lineTo(centerX, centerY);
      pdf.fill();
      startAngle += angle;
    };

    // Рисуем сектора
    drawSlice([107, 207, 107], angles.done);        // зелёный
    drawSlice([255, 184, 107], angles.inProgress);  // оранжевый
    drawSlice([255, 107, 107], angles.notStarted);  // красный

    // Легенда
    pdf.setFontSize(9);
    const legendX = 130;
    const legendY = 100;
    const boxSize = 5;

    pdf.setFillColor(107, 207, 107);
    pdf.rect(legendX, legendY, boxSize, boxSize, 'F');
    pdf.text(`Выполнено (${done})`, legendX + 10, legendY + 4);

    pdf.setFillColor(255, 184, 107);
    pdf.rect(legendX, legendY + 8, boxSize, boxSize, 'F');
    pdf.text(`В процессе (${inProgress})`, legendX + 10, legendY + 12);

    pdf.setFillColor(255, 107, 107);
    pdf.rect(legendX, legendY + 16, boxSize, boxSize, 'F');
    pdf.text(`Не начато (${notStarted})`, legendX + 10, legendY + 20);
  }

  // --- Список задач ---
  let yPosition = 130;
  pdf.setFontSize(14);
  pdf.text('Список задач:', 20, yPosition);
  yPosition += 15;

  if (projTasks.length === 0) {
    pdf.setFontSize(10);
    pdf.text('Нет задач в этом проекте', 20, yPosition);
  } else {
    pdf.setFontSize(10);

    projTasks.forEach((task, index) => {
      if (yPosition > 270) {
        pdf.addPage();
        yPosition = 20;
      }

      pdf.text(`${index + 1}.`, 20, yPosition);
      pdf.text(`${task.title || 'Без названия'}`, 30, yPosition);
      pdf.text(`${task.status || 'Не начата'}`, 180, yPosition, { align: 'right' });

      yPosition += 6;

      if (task.date || task.priority || task.owner) {
        const info = [];
        if (task.date) info.push(`📅 ${task.date}`);
        if (task.priority) info.push(`⚡ ${task.priority}`);
        if (task.owner) info.push(`👤 ${task.owner}`);
        pdf.text(info.join(' • '), 30, yPosition);
        yPosition += 5;
      }

      if (task.description) {
        const maxLength = 70;
        const desc = task.description.length > maxLength
          ? task.description.substring(0, maxLength) + '...'
          : task.description;
        pdf.text(`📝 ${desc}`, 30, yPosition);
        yPosition += 5;
      }

      yPosition += 8;
      if (index < projTasks.length - 1) pdf.line(20, yPosition - 4, 190, yPosition - 4);
    });
  }

  // --- Футер ---
  const pages = pdf.internal.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setFontSize(8);
    pdf.text(`Страница ${i} из ${pages}`, 105, 290, { align: 'center' });
    pdf.text('Сгенерировано в MyToDo', 105, 295, { align: 'center' });
  }

  // --- Сохранение ---
  pdf.save(`отчёт_${projectName}.pdf`);
}





function updateProjectList() {
  const projSet = new Set();
  tasks.forEach(t => {
    if (t.project) projSet.add(t.project.trim());
  });
  projects = Array.from(projSet);
}


function escapeHtml(s){ if(!s) return ''; return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

function hexToRgba(hex, alpha){
  if(!hex) return `rgba(0,0,0,${alpha})`;
  const h = hex.replace('#','');
  const bigint = parseInt(h,16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function isLightColor(hex){
  if(!hex) return false;
  const c = hex.replace('#','');
  if(c.length !== 6) return false;
  const r = parseInt(c.substr(0,2),16);
  const g = parseInt(c.substr(2,2),16);
  const b = parseInt(c.substr(4,2),16);
  const luminance = (0.299*r + 0.587*g + 0.114*b)/255;
  return luminance > 0.6;
}

function getContrastColor(hex){
  return isLightColor(hex) ? '#000' : '#fff';
}

function priorityClass(p){
  if(!p) return 'priority-low';
  const key = String(p).toLowerCase();
  if(key === 'high') return 'priority-high';
  if(key === 'medium') return 'priority-medium';
  return 'priority-low';
}

// ---------- RENDER ----------
function renderCategories(){
  const container = document.getElementById('categories');
  container.innerHTML = '';
  categories.forEach(cat => {
    const el = document.createElement('div');
    el.className = 'cat-item';
    el.dataset.id = cat.id;
    el.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;flex:1">
            <div class="cat-dot" style="background:${cat.color}"></div>
            <div class="cat-name" style="color:#e5e5e5">${escapeHtml(cat.name)}</div>
        </div>
      <div><button class="cat-edit" title="Edit">✏️</button></div>
    `;
    el.addEventListener('mouseenter', ()=> { el.style.background = hexToRgba(cat.color, 0.12); });
    el.addEventListener('mouseleave', ()=> { el.style.background = ''; });

    if (activeCategory === cat.id) el.classList.add('active');
    container.appendChild(el);
  });
}

function applyFilters(list){
  const q = document.getElementById('search').value.trim().toLowerCase();
  let filtered = list.filter(t => {
    const inSearch = t.title.toLowerCase().includes(q) || (t.description||'').toLowerCase().includes(q);
    return inSearch;
  });
  if(activeCategory) filtered = filtered.filter(t => t.category_id === activeCategory);
  if(filterState.from) filtered = filtered.filter(t => t.date && t.date >= filterState.from);
  if(filterState.to) filtered = filtered.filter(t => t.date && t.date <= filterState.to);
  if(filterState.priority) filtered = filtered.filter(t => t.priority === filterState.priority);
  if(filterState.project) filtered = filtered.filter(t => (t.project||'').toLowerCase().includes(filterState.project.toLowerCase()));
  if(filterState.owner) filtered = filtered.filter(t => (t.owner||'').toLowerCase().includes(filterState.owner.toLowerCase()));
  if(filterState.nodate) filtered = filtered.filter(t => !t.date);
  if(filterState.overdue){
    const today = new Date().toISOString().slice(0,10);
    filtered = filtered.filter(t => t.date && t.date < today);
  }
  return filtered;
}

function renderTasks() {
  const container = document.getElementById('tasks-container');
  container.innerHTML = '';
  const filtered = applyFilters(tasks);

  if (currentView === 'list') {
    const table = document.createElement('table');
    table.className = 'table';
    table.innerHTML = `<thead><tr>
      <th>Task</th><th>Project</th><th>Priority</th><th>Date</th><th>Owner</th><th>Category</th>
      <th>Status</th> <!-- ✅ добавлен новый столбец -->
      <th>Actions</th>
    </tr></thead>`;

    const tbody = document.createElement('tbody');
    filtered.forEach(t => {
      const cat = categories.find(c => c.id === t.category_id);
      const tr = document.createElement('tr');
      tr.dataset.id = t.id;
      const catBadgeHtml = cat
        ? `<span class="cat-badge" style="background:${cat.color}; color:${getContrastColor(cat.color)}">${escapeHtml(cat.name)}</span>`
        : '';

      tr.innerHTML = `
        <td>${escapeHtml(t.title)}</td>
        <td>${escapeHtml(t.project || '')}</td>
        <td><span class="priority-badge ${priorityClass(t.priority)}">${escapeHtml(t.priority || 'Low')}</span></td>
        <td>${escapeHtml(t.date || '')}</td>
        <td>${escapeHtml(t.owner || '')}</td>
        <td>${catBadgeHtml}</td>
        <td>${escapeHtml(t.status || 'Не начата')}</td> <!-- ✅ добавлено отображение статуса -->
        <td>
          <button class="btn edit-task" data-id="${t.id}">Edit</button>
          <button class="btn delete-task" data-id="${t.id}">Delete</button>
          <button class="btn download-docx" data-id="${t.id}">📄</button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    container.appendChild(table);
  } else if (currentView === 'cards') {
    const grid = document.createElement('div');
    grid.className = 'tasks cards-view';
    filtered.forEach(t => {
      const cat = categories.find(c => c.id === t.category_id) || {};
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.id = t.id;
      const catBadge = cat.name
        ? `<span class="cat-badge" style="background:${cat.color}; color:${getContrastColor(cat.color)}">${escapeHtml(cat.name)}</span>`
        : '';

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div class="card-title">${escapeHtml(t.title)}</div>
          <div style="width:10px;height:30px;border-radius:6px;background:${cat.color || '#ccc'}"></div>
        </div>
        <div class="card-desc">${escapeHtml(t.description || '')}</div>
        <div class="card-meta">
          ${escapeHtml(t.project || '')} •
          <span class="${priorityClass(t.priority)}">${escapeHtml(t.priority || 'Low')}</span> •
          ${escapeHtml(t.date || '')} •
          <b>${escapeHtml(t.status || 'Не начата')}</b> <!-- ✅ статус в карточке -->
        </div>
        <div style="margin-top:8px">
          ${catBadge}
          <button class="btn edit-task" data-id="${t.id}">Edit</button>
          <button class="btn delete-task" data-id="${t.id}">Delete</button>
          <button class="btn download-docx" data-id="${t.id}">📄</button>
        </div>
      `;
      grid.appendChild(card);
    });
    container.appendChild(grid);
  } else if (currentView === 'calendar') {
    renderCalendar(filtered);
  }
}


// ---------- CALENDAR VIEW ----------
function renderCalendar(tasks) {
  const container = document.getElementById('tasks-container');
  container.innerHTML = '';

  const calWrap = document.createElement('div');
  calWrap.className = 'calendar-container';

  let currentMonth = new Date().getMonth();
  let currentYear = new Date().getFullYear();

  function buildCalendar() {
    calWrap.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'calendar-header';
    const title = document.createElement('div');
    title.className = 'calendar-title';
    title.textContent = `${new Date(currentYear, currentMonth).toLocaleString('default', { month: 'long' })} ${currentYear}`;

    const nav = document.createElement('div');
    const prev = document.createElement('button');
    const next = document.createElement('button');
    prev.textContent = '←';
    next.textContent = '→';
    nav.append(prev, next);
    header.append(title, nav);
    calWrap.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'calendar-grid days-grid';

    const weekdays = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
    weekdays.forEach(d => {
      const wd = document.createElement('div');
      wd.className = 'weekday';
      wd.textContent = d;
      grid.appendChild(wd);
    });

    const firstDay = new Date(currentYear, currentMonth, 1);
    const startDay = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

    // пустые ячейки до начала месяца
    for (let i = 0; i < startDay; i++) {
      const empty = document.createElement('div');
      empty.className = 'day empty';
      grid.appendChild(empty);
    }

            // сами дни
      for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(currentYear, currentMonth, day);
      const dayStr = date.toISOString().split('T')[0];
      const dayCell = document.createElement('div');
      dayCell.className = 'day';
      dayCell.dataset.date = dayStr;

      const dayNum = document.createElement('div');
      dayNum.className = 'day-num';
      dayNum.textContent = day;
      dayCell.appendChild(dayNum);

      const dayTasks = tasks.filter(t => t.date === dayStr); // ✅ сравнение по строке
      for (let t of dayTasks) {
        const ev = document.createElement('div');
        ev.className = 'event';
        ev.textContent = t.title;
        const cat = categories.find(c => c.id === t.category_id);
        ev.style.background = cat ? cat.color : '#888';
        dayCell.appendChild(ev);
      }

      if(dayTasks.length > 0){
        dayCell.addEventListener('click', () => openDayModal(dayStr));
      }

      grid.appendChild(dayCell);
    }


    calWrap.appendChild(grid);

    prev.onclick = () => {
      currentMonth--;
      if (currentMonth < 0) { currentMonth = 11; currentYear--; }
      buildCalendar();
    };
    next.onclick = () => {
      currentMonth++;
      if (currentMonth > 11) { currentMonth = 0; currentYear++; }
      buildCalendar();
    };
  }

  buildCalendar();
  container.appendChild(calWrap);
  // Добавляем обработчики кликов по дням с задачами
    document.querySelectorAll('.day').forEach(dayEl => {
      const date = dayEl.dataset.date;
      const hasTasks = dayEl.querySelectorAll('.event').length > 0;

      if (hasTasks) {
        dayEl.addEventListener('click', () => openDayModal(date));
      }
    });

}

function openDayModal(date) {
  const modal = document.getElementById('modal-day-tasks');
  const titleEl = document.getElementById('modal-day-title');
  const contentEl = document.getElementById('modal-day-content');

  titleEl.textContent = `Задачи за ${date}`;

  // фильтруем задачи по этой дате
  const dayTasks = tasks.filter(t => t.date && t.date.startsWith(date));


  if (dayTasks.length === 0) {
    contentEl.innerHTML = `<p>Нет задач на этот день.</p>`;
  } else {
    contentEl.innerHTML = dayTasks.map(t => `
      <div class="day-task-card">
        <h4>${t.title}</h4>
        <p><b>Проект:</b> ${t.project || '—'}</p>
        <p><b>Приоритет:</b> ${t.priority}</p>
        <p><b>Исполнитель:</b> ${t.owner || '—'}</p>
        <p><b>Описание:</b> ${t.description || ''}</p>
        <p><b>Категория:</b> ${getCategoryNameById(t.category_id)}</p>
      </div>
    `).join('');
  }

  modal.classList.remove('hidden');
}

document.getElementById('modal-day-close').addEventListener('click', () => {
  document.getElementById('modal-day-tasks').classList.add('hidden');
});

function getCategoryNameById(id) {
  const c = categories.find(c => c.id == id);
  return c ? c.name : '—';
}



// ---------- INIT ----------
document.addEventListener('DOMContentLoaded', async ()=>{
  await fetchData();
  updateProjectList();
  renderCategories();
  renderTasks();

  // ---------- CATEGORY MODAL ----------
  const modalCat = document.getElementById('modal-cat');
  const catName = document.getElementById('cat-name');
  const catColor = document.getElementById('cat-color');
  const catTitle = document.getElementById('modal-cat-title');
  const catDelete = document.getElementById('cat-delete');
  let editingCategoryId = null;

      function openCategoryModal(cat = null) {
        if (cat) {
          editingCategoryId = cat.id;
          catName.value = cat.name;
          catColor.value = cat.color || '#ff7f2a';
          catTitle.textContent = 'Edit Category';
          catDelete.classList.remove('hidden');
        } else {
          editingCategoryId = null;
          catName.value = '';
          catColor.value = '#ff7f2a';
          catTitle.textContent = 'New Category';
          catDelete.classList.add('hidden');
        }
        modalCat.classList.remove('hidden');
      }

      function findClosestProject(input) {
      input = input.trim().toLowerCase();
      if(!input) return null;

      // точное совпадение
      const exact = projects.find(p => p.toLowerCase() === input);
      if(exact) return exact;

      // ищем похожее
      const similar = projects.find(p => {
        const name = p.toLowerCase();
        return name.includes(input) || input.includes(name);
      });

      return similar || null;
    }


  function closeCategoryModal() { modalCat.classList.add('hidden'); }

  document.getElementById('btn-new-category').addEventListener('click', () => openCategoryModal());
  document.getElementById('cat-cancel').addEventListener('click', closeCategoryModal);
  document.getElementById('cat-save').addEventListener('click', async ()=>{
    const name = catName.value.trim();
    const color = catColor.value || '#ff7f2a';
    if(!name) return alert('Введите название категории');
    const method = editingCategoryId?'PUT':'POST';
    const url = editingCategoryId?`/api/categories/${editingCategoryId}`:'/api/categories';
    const form = new FormData();
    form.append('name', name); form.append('color', color);
    const resp = await fetch(url,{method, body: form});
    if(!resp.ok) return alert('Ошибка сохранения категории');
    await fetchData();
    renderCategories(); renderTasks();
    closeCategoryModal();
  });
  catDelete.addEventListener('click', async ()=>{
    if(!editingCategoryId) return;
    if(!confirm('Удалить категорию?')) return;
    const resp = await fetch(`/api/categories/${editingCategoryId}`, {method:'DELETE'});
    if(!resp.ok) return alert('Ошибка удаления');
    await fetchData(); renderCategories(); renderTasks();
    closeCategoryModal();
  });

  // ---------- TASK MODAL ----------
  const modalTask = document.getElementById('modal-task');
  const taskTitle = document.getElementById('task-title');
  const taskProject = document.getElementById('task-project');
  const taskPriority = document.getElementById('task-priority');
  const taskOwner = document.getElementById('task-owner');
  const taskCategory = document.getElementById('task-category');
  const taskDate = document.getElementById('task-date');
  const taskDesc = document.getElementById('task-desc');
  const taskTitleEl = document.getElementById('modal-task-title');
  const taskStatus = document.getElementById('status'); // вместо 'task-status'

  let editingTaskId = null;
  const suggestionEl = document.getElementById('project-suggestion');

      taskProject.addEventListener('input', ()=>{
      const val = taskProject.value;
      const closest = findClosestProject(val);

      if(closest && closest.toLowerCase() !== val.toLowerCase()){
        suggestionEl.innerHTML = `Возможно, вы имели в виду: <span>${closest}</span>?`;
        suggestionEl.classList.remove('hidden');

        const span = suggestionEl.querySelector('span');
        span.onclick = ()=>{  // <-- заменяем addEventListener на прямой обработчик
          taskProject.value = closest;
          suggestionEl.classList.add('hidden');
        };
      } else {
        suggestionEl.classList.add('hidden');
      }
    });

  function populateCategorySelect(){
    taskCategory.innerHTML = '<option value="">— none —</option>';
    categories.forEach(c=>{
      const opt = document.createElement('option');
      opt.value=c.id; opt.textContent=c.name;
      taskCategory.appendChild(opt);
    });
  }

  function openTaskModal(task=null){
    populateCategorySelect();
    if(task){
      editingTaskId = task.id;
      taskTitle.value = task.title;
      taskProject.value = task.project||'';
      taskPriority.value = task.priority||'Low';
      taskOwner.value = task.owner||'';
      taskCategory.value = task.category_id||'';
      taskDate.value = task.date||'';
      taskDesc.value = task.description||'';
      taskTitleEl.textContent='Edit Task';
    } else {
      editingTaskId = null;
      taskTitle.value='';
      taskProject.value='';
      taskPriority.value='Low';
      taskOwner.value='';
      taskCategory.value='';
      taskDate.value='';
      taskDesc.value='';
      taskTitleEl.textContent='New Task';
    }
    if(task){
      taskStatus.value = task.status || 'Не начата';
    } else {
      taskStatus.value = 'Не начата';
    }


    modalTask.classList.remove('hidden');
  }
  function closeTaskModal(){ modalTask.classList.add('hidden'); }
  document.getElementById('btn-new-task').addEventListener('click', ()=>openTaskModal());
  document.getElementById('task-cancel').addEventListener('click', closeTaskModal);
  document.getElementById('task-save').addEventListener('click', async ()=>{
      const title = taskTitle.value.trim();
      if(!title) return alert('Введите название задачи');

      const form = new FormData();
      // Если редактируем — берём существующий статус, иначе по умолчанию 'Не начата'


      form.append('title', title);
      form.append('project', taskProject.value);
      form.append('priority', taskPriority.value);
      form.append('owner', taskOwner.value);
      form.append('category_id', taskCategory.value);
      form.append('date', taskDate.value);
      form.append('description', taskDesc.value);
      let status = taskStatus.value || 'Не начата';
      form.append("status", document.getElementById("status").value);
      const method = editingTaskId?'PUT':'POST';
      const url = editingTaskId?`/api/tasks/${editingTaskId}`:'/api/tasks';

      const resp = await fetch(url,{method,body:form});
      if(!resp.ok) return alert('Ошибка сохранения задачи');
      await fetchData(); renderCategories(); renderTasks(); updateProjectList();
      closeTaskModal();
    });


  // ---------- DELEGATED EVENTS ----------
  document.getElementById('tasks-container').addEventListener('click', async (e)=>{
    if(e.target.classList.contains('edit-task')){
      const id = e.target.dataset.id;
      const t = tasks.find(t=>t.id===id);
      if(t) openTaskModal(t);
    }
    if(e.target.classList.contains('delete-task')){
      const id = e.target.dataset.id;
      if(!confirm('Удалить задачу?')) return;
      const resp = await fetch(`/api/tasks/${id}`,{method:'DELETE'});
      if(!resp.ok) return alert('Ошибка удаления');
      await fetchData(); renderTasks();
    }
    if(e.target.classList.contains('download-docx')){
      const id = e.target.dataset.id;
      const task = tasks.find(t=>t.id===id);
      if(!task) return alert('Задача не найдена');
      const status = task.status || 'Не начата';
      try {
        const resp = await fetch(`/api/report_docx/${id}?status=${encodeURIComponent(status)}`);

        if(!resp.ok) throw new Error("Ошибка генерации DOCX");
        const blob = await resp.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href=url; a.download=`report_task_${id}.docx`; a.click();
        window.URL.revokeObjectURL(url);
      } catch(err){ alert(err.message); }
    }
  });

  document.getElementById('categories').addEventListener('click',(e)=>{
    if(e.target.classList.contains('cat-edit')){
      const id = e.target.closest('.cat-item').dataset.id;
      const cat = categories.find(c=>c.id===id);
      if(cat) openCategoryModal(cat);
    }
  });

  document.querySelectorAll('.view-btn').forEach(b=>{
    b.addEventListener('click', ()=>{
      currentView=b.dataset.view;
      document.querySelectorAll('.view-btn').forEach(btn=>btn.classList.remove('active'));
      b.classList.add('active');
      renderTasks();
    });
  });

  document.getElementById('search').addEventListener('input',()=>renderTasks());

  // ---------- FILTER ----------
  const modalFilter = document.getElementById('modal-filter');
  const filterBtn = document.getElementById('btn-filter');
  const fFrom = document.getElementById('filter-from');
  const fTo = document.getElementById('filter-to');
  const fPriority = document.getElementById('filter-priority');
  const fProject = document.getElementById('filter-project');
  const fOwner = document.getElementById('filter-owner');
  const fNodate = document.getElementById('filter-nodate');
  const fOverdue = document.getElementById('filter-overdue');

  filterBtn.addEventListener('click', ()=> modalFilter.classList.remove('hidden'));
  document.getElementById('filter-cancel').addEventListener('click', ()=> modalFilter.classList.add('hidden'));
  document.getElementById('filter-clear').addEventListener('click', ()=>{
    filterState={from:null,to:null,priority:"",project:"",owner:"",nodate:false,overdue:false};
    fFrom.value=fTo.value=fProject.value=fOwner.value=""; fPriority.value="";
    fNodate.checked=fOverdue.checked=false;
    renderTasks();
    modalFilter.classList.add('hidden');
  });
  document.getElementById('filter-apply').addEventListener('click',()=>{
    filterState.from=fFrom.value||null; filterState.to=fTo.value||null; filterState.priority=fPriority.value;
    filterState.project=fProject.value; filterState.owner=fOwner.value; filterState.nodate=fNodate.checked;
    filterState.overdue=fOverdue.checked;
    renderTasks(); modalFilter.classList.add('hidden');
  });

  // ---------- XLSX export/import ----------
  document.getElementById('export-xlsx').addEventListener('click', async ()=>{
    try {
      const resp = await fetch('/api/export_xlsx');
      if(!resp.ok) throw new Error('Ошибка экспорта');
      const blob = await resp.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href=url; a.download='tasks.xlsx'; a.click();
      window.URL.revokeObjectURL(url);
    } catch(err){ alert(err.message); }
  });

  document.getElementById('import-xlsx').addEventListener('change', async (e)=>{
    const file = e.target.files[0]; if(!file) return;
    const form = new FormData(); form.append('file', file);
    const resp = await fetch('/api/import_xlsx',{method:'POST',body:form});
    if(!resp.ok) return alert('Ошибка импорта');
    await fetchData(); renderCategories(); renderTasks();
  });


    // ---------- PDF export ----------
    const pdfBtn = document.getElementById('export-pdf');

    pdfBtn.addEventListener('click', () => {
      // создаём модальное окно выбора проекта
      const inputWrapper = document.createElement('div');
      inputWrapper.style.position = 'fixed';
      inputWrapper.style.top = '0';
      inputWrapper.style.left = '0';
      inputWrapper.style.width = '100vw';
      inputWrapper.style.height = '100vh';
      inputWrapper.style.background = 'rgba(0,0,0,0.4)';
      inputWrapper.style.display = 'flex';
      inputWrapper.style.alignItems = 'center';
      inputWrapper.style.justifyContent = 'center';
      inputWrapper.style.zIndex = 9999;

      const modal = document.createElement('div');
      modal.style.background = '#fff';
      modal.style.padding = '20px';
      modal.style.borderRadius = '8px';
      modal.style.width = '300px';
      modal.style.display = 'flex';
      modal.style.flexDirection = 'column';
      modal.style.gap = '8px';

      const label = document.createElement('label');
      label.textContent = 'Введите название проекта:';
      const input = document.createElement('input');
      input.type = 'text';
      input.style.padding = '6px';
      input.style.border = '1px solid #ccc';
      input.style.borderRadius = '6px';

      const suggestionEl = document.createElement('div');
      suggestionEl.style.fontSize = '0.9em';
      suggestionEl.style.color = 'blue';
      suggestionEl.style.cursor = 'pointer';

      const okBtn = document.createElement('button');
      okBtn.textContent = 'Скачать PDF';
      okBtn.className = 'btn primary';

      const cancelBtn = document.createElement('button');
      cancelBtn.textContent = 'Отмена';
      cancelBtn.className = 'btn';

      const btnWrapper = document.createElement('div');
      btnWrapper.style.display = 'flex';
      btnWrapper.style.gap = '8px';
      btnWrapper.append(cancelBtn, okBtn);

      modal.append(label, input, suggestionEl, btnWrapper);
      inputWrapper.appendChild(modal);
      document.body.appendChild(inputWrapper);

      function closeModal() {
        document.body.removeChild(inputWrapper);
      }

      input.addEventListener('input', () => {
        const val = input.value.trim().toLowerCase();
        if(!val) { suggestionEl.textContent = ''; return; }

        const closest = projects.find(p => {
          const name = p.toLowerCase();
          return name === val || name.includes(val) || val.includes(name);
        });

        if(closest && closest.toLowerCase() !== val) {
          suggestionEl.textContent = `Возможно, вы имели в виду: ${closest}`;
          suggestionEl.onclick = () => { input.value = closest; suggestionEl.textContent = ''; };
        } else {
          suggestionEl.textContent = '';
        }
      });

      okBtn.addEventListener('click', async () => {
        const projectName = input.value.trim();
        if(!projectName) return alert('Введите название проекта');
        closeModal();
        try {
          await generateProjectPDF(projectName);
        } catch(err) {
          console.error(err);
          alert("Ошибка при генерации PDF: " + err.message);
        }
      });

      cancelBtn.addEventListener('click', closeModal);
    });

});

