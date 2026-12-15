import React, { useState, useEffect, useRef } from 'react';
import api, { BASE_URL } from '../api/api';
import {
   Users, Search, Calendar, Book,
   CheckCircle, Clock, ChevronRight, Edit2,
   Lock, ArrowLeft, Loader2, Play, Download,
   Filter, ChevronDown, Send, Unlock, XCircle, X
} from 'lucide-react';
import { useToast } from '../context/ToastContext';

const ResultEvaluation = () => {
   const { showToast } = useToast();
   const [view, setView] = useState('list'); // list, detail, eval
   const [attempts, setAttempts] = useState([]);
   const [selectedCandidate, setSelectedCandidate] = useState(null);
   const [selectedAttempt, setSelectedAttempt] = useState(null);
   const [loading, setLoading] = useState(false);

   // Filters
   const [timeFilter, setTimeFilter] = useState('all');
   const [moduleFilter, setModuleFilter] = useState('');
   const [search, setSearch] = useState('');
   const [debouncedSearch, setDebouncedSearch] = useState('');

   // Pagination states
   const [page, setPage] = useState(1);
   const [pageSize, setPageSize] = useState(10);
   const [totalPages, setTotalPages] = useState(1);
   const [totalCount, setTotalCount] = useState(0);

   // Evaluation form state
   const [scores, setScores] = useState({});
   const [manualMarks, setManualMarks] = useState({}); // question_id -> true (correct) | false (incorrect) | null
   const [comments, setComments] = useState('');
   const [isSaving, setIsSaving] = useState(false);
   const [publishingId, setPublishingId] = useState(null);
   const [showFilterDropdown, setShowFilterDropdown] = useState(false);
   const searchInputRef = useRef(null);
   const fetchAbortRef = useRef(null);
   const fetchIdRef = useRef(0);

   // Search input debouncer (300ms)
   useEffect(() => {
      if (search === debouncedSearch) return;
      const handler = setTimeout(() => {
         setDebouncedSearch(search);
         setPage(1);
      }, 300);
      return () => clearTimeout(handler);
   }, [search, debouncedSearch]);

   useEffect(() => {
      if (view === 'list') {
         fetchAttempts();
      }
      return () => {
         if (fetchAbortRef.current) fetchAbortRef.current.abort();
      };
   }, [view, timeFilter, page, pageSize, debouncedSearch]);

   const fetchAttempts = async () => {
      if (fetchAbortRef.current) fetchAbortRef.current.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const requestId = ++fetchIdRef.current;

      setLoading(true);
      try {
         const res = await api.get('/admin/candidate-evaluations', {
            signal: controller.signal,
            params: { 
               time_range: timeFilter,
               page,
               page_size: pageSize,
               search: debouncedSearch
            }
         });
         if (requestId !== fetchIdRef.current) return;
         
         if (res.data && typeof res.data === 'object' && 'items' in res.data) {
            setAttempts(res.data.items);
            setTotalCount(res.data.total || 0);
            setTotalPages(res.data.pages || 1);
         } else {
            setAttempts(res.data || []);
            setTotalCount(res.data?.length || 0);
            setTotalPages(1);
         }
      } catch (err) {
         if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
         console.error(err);
      } finally {
         if (requestId === fetchIdRef.current) {
            setLoading(false);
         }
      }
   };

   const handleCandidateClickFromAttempt = async (attempt) => {
      setLoading(true);
      try {
         const res = await api.get(`/admin/candidate-results/${attempt.user_id}`);
         setSelectedCandidate({
            id: attempt.user_id,
            fullname: attempt.candidate_name,
            email: attempt.candidate_email,
            results: res.data.results
         });
         setView('detail');
      } catch (err) {
         showToast('Failed to load candidate results', 'error');
      } finally {
         setLoading(false);
      }
   };

   const handleModuleClick = async (attemptId) => {
      setLoading(true);
      try {
         const res = await api.get(`/admin/attempt/${attemptId}`);
         setSelectedAttempt(res.data);
         const initialScores = {};
         const initialManual = {};
         res.data.answers.forEach(a => {
            initialScores[a.question_id] = a.marks_obtained ?? 0;
            // Load persistent evaluation_status (correct/wrong)
            if (a.evaluation_status === 'correct' || a.evaluation_status === 'wrong') {
               initialManual[a.question_id] = a.evaluation_status === 'correct';
            } else {
               const isAutoEval = ['MCQ', 'AUDIO_MCQ', 'DRAG_DROP_ORDERING', 'DRAG_DROP_SLOTS'].includes(a.question_type);
               if (isAutoEval) {
                  if (['MCQ', 'AUDIO_MCQ'].includes(a.question_type)) {
                     const isCorrect = Boolean(a.selected_option_text && a.selected_option_text === a.correct_option_text);
                     initialManual[a.question_id] = isCorrect;
                  } else {
                     initialManual[a.question_id] = ((a.marks_obtained || 0) >= a.question_marks && a.question_marks > 0);
                  }
               } else {
                  const maxQ = parseFloat(a.question_marks || 0);
                  const obt = parseFloat(a.marks_obtained || 0);
                  initialManual[a.question_id] = maxQ > 0 ? obt >= (maxQ * 0.5) : null;
               }
            }
         });
         setScores(initialScores);
         setManualMarks(initialManual);
         setComments(res.data.evaluator_comments || '');
         setView('eval');
      } catch (err) {
         showToast('Failed to load attempt details', 'error');
      } finally {
         setLoading(false);
      }
   };

   if (loading && view !== 'list') return (
      <div className="loading-state-centered">
         <Loader2 className="animate-spin" size={40} color="#007373" />
         <p>Preparing evaluation details...</p>
      </div>
   );

   const refreshCandidateDetail = async (userId) => {
      const res = await api.get(`/admin/candidate-results/${userId}`);
      setSelectedCandidate(prev => prev ? { ...prev, results: res.data.results } : prev);
   };

   const handleToggleCandidatePublish = async (publish) => {
      if (!selectedCandidate) return;
      setPublishingId('all');
      try {
         const endpoint = publish
            ? `/admin/publish-results/${selectedCandidate.id}`
            : `/admin/unpublish-results/${selectedCandidate.id}`;
         const res = await api.post(endpoint);
         showToast(res.data?.message || (publish ? 'Results published to candidate' : 'Results unpublished'), 'success');
         await refreshCandidateDetail(selectedCandidate.id);
      } catch (err) {
         showToast(err.response?.data?.detail || 'Failed to update publish status', 'error');
      } finally {
         setPublishingId(null);
      }
   };

   const handleToggleAttemptPublish = async (attemptId, publish) => {
      setPublishingId(attemptId);
      try {
         const endpoint = publish
            ? `/admin/publish-attempt/${attemptId}`
            : `/admin/unpublish-attempt/${attemptId}`;
         const res = await api.post(endpoint);
         showToast(res.data?.message || (publish ? 'Module result published' : 'Module result unpublished'), 'success');
         if (selectedCandidate) {
            await refreshCandidateDetail(selectedCandidate.id);
         }
         if (view === 'eval' && selectedAttempt?.id === attemptId) {
            await handleModuleClick(attemptId);
         }
      } catch (err) {
         showToast(err.response?.data?.detail || 'Failed to update publish status', 'error');
      } finally {
         setPublishingId(null);
      }
   };

   const handleUnlockAttempt = async (attemptId) => {
      setIsSaving(true);
      try {
         await api.post(`/admin/unlock-attempt/${attemptId}`);
         showToast('Attempt unlocked for editing', 'info');
         await handleModuleClick(attemptId);
         if (selectedCandidate) {
            await refreshCandidateDetail(selectedCandidate.id);
         }
      } catch (err) {
         showToast(err.response?.data?.detail || 'Failed to unlock attempt', 'error');
      } finally {
         setIsSaving(false);
      }
   };

   const submitEvaluation = async (lock = false, publish = false) => {
      setIsSaving(true);
      try {
         // Normalize scores and convert boolean manualMarks to API statuses
         const normalizedScores = {};
         Object.entries(scores).forEach(([qid, val]) => {
            const parsed = parseFloat(val);
            normalizedScores[qid] = isNaN(parsed) ? 0 : parsed;
         });

         const apiManualMarks = {};
         Object.entries(manualMarks).forEach(([qid, val]) => {
            if (val !== null) apiManualMarks[qid] = val ? 'correct' : 'wrong';
         });

         const evalRes = await api.post(`/admin/evaluate/${selectedAttempt.id}`, {
            scores: normalizedScores,
            manual_marks: apiManualMarks,
            comments,
            is_locked: publish ? true : lock,
            publish
         });
         showToast(
            publish
               ? 'Evaluation saved & published to candidate!'
               : (lock ? 'Evaluation finalized and locked' : 'Changes saved (unpublished)'),
            publish || lock ? 'success' : 'info'
         );
         if (selectedCandidate) {
            await refreshCandidateDetail(selectedCandidate.id);
         }
         if (publish || lock) {
            setView(selectedCandidate ? 'detail' : 'list');
         } else {
            setSelectedAttempt(prev => prev ? {
               ...prev,
               total_score: evalRes.data?.score ?? prev.total_score,
               is_passed: evalRes.data?.passed ?? prev.is_passed,
               evaluator_comments: comments
            } : prev);
         }
      } catch (err) {
         const detail = err.response?.data?.detail;
         const errorMsg = Array.isArray(detail)
            ? detail.map(d => `${d.loc[1]}: ${d.msg}`).join('\n')
            : detail || 'Evaluation failed';
         showToast(errorMsg, 'error');
      } finally {
         setIsSaving(false);
      }
   };



   if (view === 'list') return (
      <div className="eval-module fade-in">
         <div className="module-header">
            <h2>Result Evaluation</h2>
            <div className="filters">
               <div className="search-box" onClick={() => searchInputRef.current?.focus()}>
                  <Search size={18} style={{ color: '#64748b', flexShrink: 0 }} />
                  <input
                     ref={searchInputRef}
                     placeholder="Search candidate..."
                     value={search}
                     onChange={e => setSearch(e.target.value)}
                  />
                  {loading && <Loader2 size={16} className="animate-spin" style={{ color: '#007373', flexShrink: 0 }} />}
                  {search && !loading && (
                     <button
                        type="button"
                        onClick={(e) => {
                           e.stopPropagation();
                           setSearch('');
                           setDebouncedSearch('');
                           setPage(1);
                           searchInputRef.current?.focus();
                        }}
                        style={{ background: 'none', border: 'none', color: '#94a3b8', padding: '2px', display: 'flex', alignItems: 'center', cursor: 'pointer' }}
                        title="Clear search"
                     >
                        <X size={15} />
                     </button>
                  )}
               </div>
               <div className="premium-dropdown" onClick={() => setShowFilterDropdown(!showFilterDropdown)}>
                  <Filter size={16} className="p-icon" />
                  <span className="current-value">
                     {timeFilter === 'all' ? 'All Activity' : 
                      timeFilter === 'today' ? 'Today' : 
                      timeFilter === 'yesterday' ? 'Yesterday' : 'Last 7 Days'}
                  </span>
                  <ChevronDown size={16} className={`p-chevron ${showFilterDropdown ? 'open' : ''}`} />
                  
                  {showFilterDropdown && (
                     <div className="dropdown-menu-custom fade-in-down">
                        <div className={`menu-item ${timeFilter === 'all' ? 'active' : ''}`} onClick={() => { setTimeFilter('all'); setShowFilterDropdown(false); }}>All Activity</div>
                        <div className={`menu-item ${timeFilter === 'today' ? 'active' : ''}`} onClick={() => { setTimeFilter('today'); setShowFilterDropdown(false); }}>Today</div>
                        <div className={`menu-item ${timeFilter === 'yesterday' ? 'active' : ''}`} onClick={() => { setTimeFilter('yesterday'); setShowFilterDropdown(false); }}>Yesterday</div>
                        <div className={`menu-item ${timeFilter === 'week' ? 'active' : ''}`} onClick={() => { setTimeFilter('week'); setShowFilterDropdown(false); }}>Last 7 Days</div>
                     </div>
                  )}
               </div>
            </div>
         </div>

         <div className="candidate-table card">
            <table>
               <thead>
                  <tr>
                     <th>Candidate</th>
                     <th>Last Activity</th>
                     <th>Progress</th>
                     <th>Publish Status</th>
                     <th>Actions</th>
                  </tr>
               </thead>
               <tbody style={{ opacity: loading && attempts.length > 0 ? 0.55 : 1, transition: 'opacity 0.15s ease' }}>
                  {loading && attempts.length === 0 ? (
                     <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: '48px 0', color: '#64748b' }}>
                           <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', fontWeight: 600 }}>
                              <Loader2 className="animate-spin" size={20} color="#007373" />
                              <span>Loading candidates...</span>
                           </div>
                        </td>
                     </tr>
                  ) : attempts.length === 0 ? (
                     <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: '48px 0', color: '#64748b' }}>
                           No candidate evaluations found.
                        </td>
                     </tr>
                  ) : (
                     attempts.map(a => (
                        <tr key={a.user_id}>
                           <td>
                              <div className="user-info-row">
                                 <Users size={16} />
                                 <div>
                                    <p className="bold">{a.candidate_name}</p>
                                    <p className="sub-text">{a.candidate_email}</p>
                                 </div>
                              </div>
                           </td>
                           <td>
                              <div className="activity-cell">
                                 <Calendar size={14} />
                                 <span>{a.last_activity ? new Date(a.last_activity).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'No activity'}</span>
                              </div>
                           </td>
                           <td>
                              <div className="progress-cell">
                                 <div className="progress-info">
                                    <Book size={14} />
                                    <span>{a.completed_modules} / {a.total_modules} Modules</span>
                                 </div>
                                 <div className="mini-progress-bar">
                                    <div className="bar-fill" style={{ width: `${(a.completed_modules / (a.total_modules || 1)) * 100}%` }}></div>
                                 </div>
                              </div>
                           </td>
                           <td>
                              {a.completed_modules === 0 ? (
                                 <span className="pending-tag">No Submissions</span>
                              ) : a.is_published ? (
                                 <span className="pub-tag"><CheckCircle size={13} /> Published ({a.published_modules ?? a.completed_modules}/{a.completed_modules})</span>
                              ) : (
                                 <span className="status-tag action_required">
                                    Pending Publish ({a.pending_publish_count ?? a.completed_modules})
                                 </span>
                              )}
                           </td>
                           <td>
                              <button onClick={() => handleCandidateClickFromAttempt({ user_id: a.user_id, candidate_name: a.candidate_name, candidate_email: a.candidate_email })} className="btn-secondary">
                                 {a.pending_publish_count > 0 ? 'Review & Publish' : 'View Evaluation'} <ChevronRight size={16} />
                              </button>
                           </td>
                        </tr>
                     ))
                  )}
               </tbody>
            </table>

            {/* Premium Pagination Footer */}
            <div className="pagination-footer">
               <div className="pagination-info">
                  Showing <span className="bold">{attempts.length > 0 ? (page - 1) * pageSize + 1 : 0}</span> to{' '}
                  <span className="bold">{Math.min(page * pageSize, totalCount)}</span> of{' '}
                  <span className="bold">{totalCount}</span> candidates
               </div>
               
               <div className="pagination-controls">
                  <button 
                     onClick={() => setPage(p => Math.max(p - 1, 1))} 
                     disabled={page === 1}
                     className="page-btn prev-next"
                  >
                     Previous
                  </button>
                  {(() => {
                     const pages = [];
                     const maxVisible = 5;
                     if (totalPages <= maxVisible) {
                        for (let i = 1; i <= totalPages; i++) pages.push(i);
                     } else {
                        pages.push(1);
                        const start = Math.max(2, page - 1);
                        const end = Math.min(totalPages - 1, page + 1);
                        if (start > 2) pages.push('...');
                        for (let i = start; i <= end; i++) pages.push(i);
                        if (end < totalPages - 1) pages.push('...');
                        pages.push(totalPages);
                     }
                     return pages.map((p, idx) => (
                        <button
                           key={idx}
                           onClick={() => typeof p === 'number' && setPage(p)}
                           disabled={p === '...'}
                           className={`page-btn ${p === page ? 'active' : ''} ${p === '...' ? 'dots' : ''}`}
                        >
                           {p}
                        </button>
                     ));
                  })()}
                  <button 
                     onClick={() => setPage(p => Math.min(p + 1, totalPages))} 
                     disabled={page === totalPages}
                     className="page-btn prev-next"
                  >
                     Next
                  </button>
               </div>
               
               <div className="page-size-selector">
                  <span>Show</span>
                  <select value={pageSize} onChange={(e) => { setPageSize(parseInt(e.target.value)); setPage(1); }}>
                     <option value="10">10</option>
                     <option value="20">20</option>
                     <option value="30">30</option>
                  </select>
                  <span>per page</span>
               </div>
            </div>
         </div>

         <style>{`
        .eval-module { padding: 40px; }
        .module-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px; }
        .filters { display: flex; gap: 16px; align-items: center; }
        .search-box { display: flex; align-items: center; gap: 6px; background: white; border: 1px solid var(--border); border-radius: 12px; padding: 0 12px; height: 46px; min-width: 260px; cursor: text; transition: all 0.2s; }
        .search-box:focus-within { border-color: #007373; box-shadow: 0 0 0 4px rgba(0, 115, 115, 0.1); }
        .search-box input { border: none !important; padding: 10px 4px; outline: none !important; box-shadow: none !important; background: transparent; width: 100%; font-size: 14px; }
        
        .premium-dropdown { position: relative; display: flex; align-items: center; background: white; border: 1px solid var(--border); border-radius: 12px; padding: 0 16px; height: 46px; min-width: 200px; transition: all 0.2s; cursor: pointer; user-select: none; }
        .premium-dropdown:hover { border-color: #007373; background: #f8fafc; }
        .current-value { font-size: 14px; font-weight: 700; color: #1e293b; flex: 1; }
        .p-icon { color: #007373; margin-right: 12px; }
        .p-chevron { color: #64748b; transition: transform 0.2s; }
        .p-chevron.open { transform: rotate(180deg); }
        
        .dropdown-menu-custom { position: absolute; top: calc(100% + 8px); left: 0; width: 100%; background: white; border-radius: 12px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1); border: 1px solid #e2e8f0; z-index: 100; overflow: hidden; padding: 6px; }
        .menu-item { padding: 10px 14px; border-radius: 8px; font-size: 14px; font-weight: 500; color: #475569; transition: all 0.2s; }
        .menu-item:hover { background: #f1f5f9; color: #007373; }
        .menu-item.active { background: #eaf5f5; color: #007373; font-weight: 700; }
        
        .fade-in-down { animation: fadeInDown 0.2s ease-out; }
        @keyframes fadeInDown { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: translateY(0); } }
        
        .candidate-table { padding: 0; }
        table { width: 100%; border-collapse: collapse; }
        th { text-align: left; padding: 16px 24px; background: #f8fafc; font-size: 13px; color: var(--secondary); border-bottom: 1px solid var(--border); }
        td { padding: 16px 24px; border-bottom: 1px solid var(--border); }
        .user-info-row { display: flex; align-items: center; gap: 12px; }
        .bold { font-weight: 700; color: var(--text-main); margin: 0; }
        .sub-text { font-size: 12px; color: var(--secondary); margin: 0; }
        .status-tag { font-size: 10px; font-weight: 800; padding: 4px 8px; border-radius: 4px; text-transform: uppercase; }
        .status-tag.completed { background: #f0fdf4; color: #16a34a; }
        .status-tag.in_progress { background: #fffbeb; color: #d97706; }
        .status-tag.action_required { background: #fef2f2; color: #ef4444; border: 1px solid #fee2e2; }
        .status-tag.partial { background: #eaf5f5; color: #007373; }
        .activity-cell { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #475569; font-weight: 500; }
        .progress-cell { display: flex; flex-direction: column; gap: 6px; min-width: 150px; }
        .progress-info { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: #475569; }
        .mini-progress-bar { width: 100%; height: 6px; background: #f1f5f9; border-radius: 10px; overflow: hidden; }
        .bar-fill { height: 100%; background: #007373; border-radius: 10px; transition: width 0.3s ease; }
        .pub-tag { display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: #16a34a; background: #f0fdf4; padding: 4px 10px; border-radius: 20px; }
        .pending-tag { display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: #64748b; background: #f1f5f9; padding: 4px 10px; border-radius: 20px; }
        .btn-secondary { display: flex; align-items: center; gap: 4px; padding: 8px 16px; font-size: 13px; }

        /* Premium Pagination Footer Styles */
        .pagination-footer { display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; border-top: 1px solid #f1f5f9; background: #ffffff; flex-wrap: wrap; gap: 16px; border-bottom-left-radius: 16px; border-bottom-right-radius: 16px; }
        .pagination-info { font-size: 14px; color: #64748b; }
        .pagination-controls { display: flex; align-items: center; gap: 8px; }
        .page-btn { height: 38px; min-width: 38px; padding: 0 12px; display: flex; align-items: center; justify-content: center; border-radius: 8px; font-size: 14px; font-weight: 500; cursor: pointer; border: 1px solid #e2e8f0; background: white; color: #475569; transition: all 0.2s ease; }
        .page-btn:hover:not(:disabled):not(.dots) { border-color: #cbd5e1; background: #f8fafc; color: #1e293b; transform: translateY(-1px); }
        .page-btn.active { background: #007373; color: white; border-color: #007373; box-shadow: 0 4px 6px -1px rgba(0, 115, 115, 0.2); font-weight: 600; }
        .page-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .page-btn.dots { border-color: transparent; background: transparent; cursor: default; }
        .page-btn.prev-next { font-weight: 600; }
        .page-size-selector { display: flex; align-items: center; gap: 8px; font-size: 14px; color: #64748b; }
        .page-size-selector select { padding: 6px 12px; border-radius: 8px; border: 1px solid #e2e8f0; background: #f8fafc; font-size: 14px; color: #1e293b; cursor: pointer; outline: none; transition: all 0.2s; }
      `}</style>
      </div>
   );

   if (view === 'detail') {
      const completedResults = (selectedCandidate.results || []).filter(r => r.status === 'COMPLETED');
      const unpublishedCount = completedResults.filter(r => !r.is_published).length;
      const allPublished = completedResults.length > 0 && unpublishedCount === 0;

      return (
      <div className="detail-module fade-in">
         <style>{`
            .candidate-hero { display: flex; justify-content: space-between; align-items: center; gap: 20px; flex-wrap: wrap; }
            .hero-actions { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
            .btn-publish { display: inline-flex; align-items: center; gap: 8px; background: #007373 !important; color: white !important; border: none; padding: 11px 20px; border-radius: 12px; font-weight: 700; font-size: 14px; cursor: pointer; transition: all 0.2s; box-shadow: 0 4px 12px rgba(0, 115, 115,0.2); }
            .btn-publish:hover:not(:disabled) { background: #005959 !important; transform: translateY(-1px); box-shadow: 0 8px 16px rgba(0, 115, 115,0.3); }
            .btn-publish:disabled { opacity: 0.6; cursor: not-allowed; }
            .btn-unpublish { display: inline-flex; align-items: center; gap: 6px; background: #fff7ed; color: #c2410c; border: 1px solid #fed7aa; padding: 10px 16px; border-radius: 12px; font-weight: 700; font-size: 13px; cursor: pointer; transition: all 0.2s; }
            .btn-unpublish:hover:not(:disabled) { background: #ffedd5; }
            .published-badge { display: inline-flex; align-items: center; gap: 8px; background: #f0fdf4; color: #16a34a; padding: 10px 18px; border-radius: 12px; font-weight: 700; font-size: 14px; border: 1px solid #dcfce7; }
            .pending-pub-badge { display: inline-flex; align-items: center; gap: 6px; background: #fffbeb; color: #b45309; padding: 8px 14px; border-radius: 12px; font-weight: 700; font-size: 13px; border: 1px solid #fde68a; }
            .card-actions-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
            .mod-pub-pill { font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; display: inline-flex; align-items: center; gap: 4px; }
            .mod-pub-pill.live { background: #f0fdf4; color: #16a34a; border: 1px solid #bbf7d0; }
            .mod-pub-pill.pending { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
         `}</style>
         <button onClick={() => setView('list')} className="back-btn"><ArrowLeft size={18} /> Back to List</button>

         <div className="candidate-hero card">
            <div className="hero-info">
               <h1>{selectedCandidate.fullname}</h1>
               <p>{selectedCandidate.email} • Candidate ID: #{selectedCandidate.id}</p>
            </div>
            <div className="hero-actions">
               {completedResults.length === 0 ? (
                  <span className="pending-pub-badge"><Clock size={16} /> No Completed Modules</span>
               ) : allPublished ? (
                  <>
                     <span className="published-badge"><CheckCircle size={18} /> All Results Published</span>
                     <button
                        onClick={() => handleToggleCandidatePublish(false)}
                        className="btn-unpublish"
                        disabled={publishingId !== null}
                     >
                        <XCircle size={16} /> Unpublish All
                     </button>
                  </>
               ) : (
                  <>
                     <span className="pending-pub-badge"><Clock size={16} /> {unpublishedCount} Pending Publish</span>
                     <button
                        onClick={() => handleToggleCandidatePublish(true)}
                        className="btn-publish"
                        disabled={publishingId !== null}
                     >
                        {publishingId === 'all' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                        Publish All Results
                     </button>
                  </>
               )}
            </div>
         </div>

         <div className="module-results-grid">
            {['Speaking', 'Listening', 'Writing', 'Reading', 'Grammar & Vocabulary', 'Numeracy'].map(modName => {
               const attempt = selectedCandidate.results?.find(r => r.module_name === modName);
               const isCompleted = attempt?.status === 'COMPLETED';
               const isAttempted = attempt?.status === 'IN_PROGRESS';
               return (
                  <div key={modName} className={`mod-result-card card ${attempt ? 'has-data' : 'no-data'} ${isCompleted ? 'completed' : ''} ${isAttempted ? 'attempted' : ''}`}>
                     <div className="res-header">
                        <h3>{modName}</h3>
                        {attempt && (
                           <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              {isCompleted && (
                                 <span className={`mod-pub-pill ${attempt.is_published ? 'live' : 'pending'}`}>
                                    {attempt.is_published ? 'Published' : 'Pending Publish'}
                                 </span>
                              )}
                              <span className={`status-tag ${attempt.status.toLowerCase()}`}>
                                 {isAttempted ? 'ATTEMPTED' : attempt.status}
                              </span>
                           </div>
                        )}
                     </div>

                     {isCompleted ? (
                        <div className="res-body">
                           <div className="score-display">
                              <span className="score-val">{parseFloat(attempt.score || 0)}</span>
                              <span className="score-label">
                                 {attempt.total_possible > 0 ? `/ ${attempt.total_possible} Marks` : 'Points'}
                              </span>
                           </div>

                           <div className="card-actions-row">
                              <button onClick={() => handleModuleClick(attempt.id)} className="btn-primary">
                                 {attempt.is_published ? 'View Evaluation' : 'Review & Edit'}
                              </button>
                              {attempt.is_published ? (
                                 <button
                                    onClick={() => handleToggleAttemptPublish(attempt.id, false)}
                                    className="btn-unpublish"
                                    disabled={publishingId !== null}
                                 >
                                    {publishingId === attempt.id ? <Loader2 size={14} className="animate-spin" /> : 'Unpublish'}
                                 </button>
                              ) : (
                                 <button
                                    onClick={() => handleToggleAttemptPublish(attempt.id, true)}
                                    className="btn-publish"
                                    style={{ padding: '10px 16px', fontSize: '13px' }}
                                    disabled={publishingId !== null}
                                 >
                                    {publishingId === attempt.id ? <Loader2 size={14} className="animate-spin" /> : <><Send size={14} /> Publish</>}
                                 </button>
                              )}
                           </div>
                        </div>
                     ) : isAttempted ? (
                        <div className="res-body">
                           <div className="score-display attempted-score">
                              <span className="score-val">Attempted</span>
                              <span className="score-label">Not Submitted</span>
                           </div>
                           <div className="attempt-note">
                              This candidate has started the test, but it has not been submitted yet.
                           </div>
                        </div>
                     ) : (
                        <div className="res-empty">
                           <Clock size={40} opacity={0.2} />
                           <p>Not attempted yet</p>
                        </div>
                     )}
                  </div>
               );
            })}
         </div>

         <style>{`
         .detail-module { padding: 40px; }
         .back-btn { display: flex; align-items: center; gap: 8px; font-weight: 500; color: var(--secondary); margin-bottom: 24px; border: none; background: none; cursor: pointer; }
         .candidate-hero { padding: 40px; margin-bottom: 30px; background: white; color: var(--text-main); border: 1px solid var(--border); border-radius: 16px; }
         .hero-info h1 { margin-bottom: 8px; font-size: 32px; color: #1e293b; }
         .hero-info p { color: #64748b; font-size: 16px; margin: 0; }
         .module-results-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 24px; }
         .mod-result-card { padding: 30px; border: 2px solid transparent; border-radius: 16px; }
         .mod-result-card.has-data { border-color: #eaf5f5; }
         .mod-result-card.completed { border-color: #dcfce7; background: linear-gradient(to bottom right, #ffffff, #f0fdf4); }
         .mod-result-card.attempted { border-color: #fde68a; background: linear-gradient(to bottom right, #ffffff, #fffbeb); }
         .res-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; gap: 8px; flex-wrap: wrap; }
         .score-display { margin-bottom: 20px; }
         .score-val { font-size: 32px; font-weight: 700; color: var(--primary); }
         .score-label { font-size: 14px; color: var(--secondary); margin-left: 8px; }
         .attempted-score .score-val { color: #d97706; font-size: 28px; }
         .attempted-score .score-label { color: #92400e; margin-left: 0; display: block; margin-top: 6px; }
         .attempt-note { padding: 14px 16px; border-radius: 12px; background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; font-size: 14px; font-weight: 600; line-height: 1.5; }
         .res-empty { text-align: center; color: var(--secondary); opacity: 0.6; padding: 20px 0; }
       `}</style>
      </div>
      );
   }

   if (view === 'eval') {
      const liveTotal = Math.round(
         Object.values(scores).reduce((acc, score) => acc + (parseFloat(score) || 0), 0) * 100
      ) / 100;
      const canEdit = !selectedAttempt.is_published && !selectedAttempt.is_locked;

      return (
         <div className="evaluation-module fade-in">
         <button
            onClick={() => setView(selectedCandidate ? 'detail' : 'list')}
            className="back-btn"
            style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500, color: '#64748b', marginBottom: '24px', border: 'none', background: 'none', cursor: 'pointer' }}
         >
            <ArrowLeft size={18} /> Back
         </button>

         <div className="eval-header-row">
            <div>
               <h2>{selectedAttempt.module} Evaluation</h2>
               <p>Candidate: {selectedAttempt.candidate}</p>
            </div>
            <div className="eval-actions">
               {selectedAttempt.is_published ? (
                  <>
                     <span className="published-badge-eval"><CheckCircle size={16} /> Published (Visible to Candidate)</span>
                     <button
                        className="btn-unpublish-eval"
                        onClick={() => handleToggleAttemptPublish(selectedAttempt.id, false)}
                        disabled={publishingId !== null || isSaving}
                     >
                        {publishingId === selectedAttempt.id ? <Loader2 size={16} className="animate-spin" /> : 'Unpublish to Edit'}
                     </button>
                  </>
               ) : selectedAttempt.is_locked ? (
                  <>
                     <span className="locked-badge"><Lock size={16} /> Result Locked</span>
                     <button
                        className="btn-secondary"
                        onClick={() => handleUnlockAttempt(selectedAttempt.id)}
                        disabled={isSaving}
                     >
                        <Unlock size={16} /> Unlock to Edit
                     </button>
                     <button
                        className="btn-publish-eval"
                        onClick={() => handleToggleAttemptPublish(selectedAttempt.id, true)}
                        disabled={publishingId !== null || isSaving}
                     >
                        {publishingId === selectedAttempt.id ? <Loader2 size={16} className="animate-spin" /> : <><Send size={16} /> Publish Result</>}
                     </button>
                  </>
               ) : (
                  <>
                     <button className="btn-secondary" onClick={() => submitEvaluation(false, false)} disabled={isSaving}>
                        {isSaving ? 'Saving...' : 'Save Changes'}
                     </button>
                     <button className="btn-publish-eval" onClick={() => submitEvaluation(true, true)} disabled={isSaving}>
                        {isSaving ? <Loader2 className="animate-spin" size={16} /> : <><Send size={16} /> Save & Publish</>}
                     </button>
                  </>
               )}
            </div>
         </div>

         <div className="score-eval-banner" style={{ background: 'linear-gradient(to right, #f8fafc, #eaf5f5)', padding: '20px', borderRadius: '12px', marginBottom: '30px', border: '1px solid #e2e8f0', display: 'flex', gap: '24px', alignItems: 'center' }}>
            <div style={{ flex: '1' }}>
               <h4 style={{ fontSize: '13px', textTransform: 'uppercase', color: '#64748b', fontWeight: '800', marginBottom: '8px' }}>
                  {selectedAttempt.is_published ? 'Published Result' : 'Review Before Publish'}
               </h4>
               <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                  <span style={{ fontSize: '20px', fontWeight: '800', color: '#1e293b' }}>Evaluation Summary</span>
               </div>
               <p style={{ fontSize: '14px', color: '#475569', margin: 0 }}>
                  {selectedAttempt.is_published
                     ? `This ${selectedAttempt.module} result is published and visible to the candidate.`
                     : `Review responses, mark questions Correct or Wrong, or edit AI-generated Writing/Speaking scores before publishing.`}
               </p>
            </div>
            <div style={{ textAlign: 'right', borderLeft: '1px solid #e2e8f0', paddingLeft: '24px' }}>
               <div style={{ fontSize: '12px', color: '#64748b', fontWeight: '700', marginBottom: '4px' }}>LIVE SCORE</div>
               <div style={{ fontSize: '28px', fontWeight: '900', color: '#007373' }}>
                  {liveTotal}
                  {selectedAttempt.total_possible > 0 && (
                     <span style={{ fontSize: '16px', color: '#64748b', fontWeight: '700' }}> / {selectedAttempt.total_possible}</span>
                  )}
               </div>
            </div>
         </div>

         <div className="answers-list">
            {selectedAttempt.answers.map((ans, i) => {
               const currentScoreVal = scores[ans.question_id] !== undefined ? scores[ans.question_id] : (ans.marks_obtained ?? 0);
               const isMarkedCorrect = manualMarks[ans.question_id] === true;
               const isMarkedWrong = manualMarks[ans.question_id] === false;
               const isAiPrompt = ['WRITING_PROMPT', 'SPEAKING_PROMPT'].includes(ans.question_type);

               return (
               <div key={ans.question_id || i} className="ans-review-card card">
                  <div className="ans-meta">
                     <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span className="q-label">Question {i + 1} ({ans.question_type})</span>
                        {isMarkedCorrect && (
                           <span style={{ fontSize: '11px', fontWeight: '800', color: '#16a34a', background: '#f0fdf4', padding: '3px 10px', borderRadius: '999px', border: '1px solid #bbf7d0' }}>
                              ✓ Marked Correct
                           </span>
                        )}
                        {isMarkedWrong && (
                           <span style={{ fontSize: '11px', fontWeight: '800', color: '#ef4444', background: '#fef2f2', padding: '3px 10px', borderRadius: '999px', border: '1px solid #fecaca' }}>
                              ✗ Marked Wrong
                           </span>
                        )}
                     </div>
                     <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '13px', color: '#64748b', fontWeight: '600' }}>Score:</span>
                         <span style={{ fontWeight: '800', fontSize: '15px', color: '#007373', background: '#eaf5f5', padding: '4px 12px', borderRadius: '8px' }}>
                            {`${currentScoreVal === '' ? 0 : currentScoreVal} / ${ans.question_marks}`}
                         </span>
                     </div>
                  </div>
                  <p className="q-txt">{ans.question_text}</p>

                  <div className="ans-body">
                     {/* Answer Content Display */}
                     {ans.question_type === 'WRITING_PROMPT' ? (
                        <div className="writing-preview">{ans.text_response || 'No submission received.'}</div>
                     ) : ans.question_type === 'SPEAKING_PROMPT' ? (
                        <div className="audio-preview">
                           {ans.audio_response ? (
                              <>
                                 <audio controls src={`${BASE_URL}/${ans.audio_response}`} />
                                 <a href={`${BASE_URL}/${ans.audio_response}`} className="dl-btn" download><Download size={14} /> Download Audio</a>
                              </>
                           ) : <p className="sub-text">No audio recorded</p>}
                           {ans.transcribed_text && (
                              <div className="writing-preview" style={{ marginTop: '10px', fontSize: '14px' }}>
                                 <div style={{ fontSize: '11px', fontWeight: '800', color: '#64748b', textTransform: 'uppercase', marginBottom: '6px' }}>AI Transcript</div>
                                 {ans.transcribed_text}
                              </div>
                           )}
                        </div>
                     ) : (ans.question_type === 'DRAG_DROP_ORDERING' || ans.question_type === 'DRAG_DROP_SLOTS') ? (
                        <div className="dd-ordering-preview">
                           {ans.text_response ? (() => {
                              let userMapping = [];
                              try { userMapping = JSON.parse(ans.text_response); } catch (e) { return <p className="sub-text">Malformed result</p>; }
                              const data = ans.drag_drop_data || { items: [] };
                              const isOrdering = ans.question_type === 'DRAG_DROP_ORDERING';

                              return (
                                 <div className="ordering-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    {userMapping.map((itemId, pos) => {
                                       if (itemId === null && !isOrdering) return (
                                          <div key={pos} style={{ background: '#fef2f2', padding: '8px 12px', borderRadius: '8px', border: '1px solid #fecaca', fontSize: '13px', color: '#64748b' }}>
                                             <span style={{ fontWeight: 700 }}>{pos + 1}.</span> [Empty Slot]
                                          </div>
                                       );
                                       const item = data.items?.[itemId] || `Item ${itemId}`;
                                       const itemText = typeof item === 'string' ? item : item.text;
                                       const itemOrder = typeof item === 'string' ? (itemId + 1) : item.order;
                                       const isCorrectPos = itemOrder === (pos + 1);
                                       return (
                                          <div key={pos} style={{
                                             background: isCorrectPos ? '#f0fdf4' : '#fef2f2',
                                             padding: '8px 12px',
                                             borderRadius: '8px',
                                             border: `1px solid ${isCorrectPos ? '#bbf7d0' : '#fecaca'}`,
                                             fontSize: '13px',
                                             display: 'flex',
                                             alignItems: 'center',
                                             gap: '10px'
                                          }}>
                                             <span style={{ fontWeight: 700, color: '#64748b', width: '20px' }}>{pos + 1}.</span>
                                             <span style={{ flex: 1 }}>{itemText}</span>
                                             {!isCorrectPos && <span style={{ fontSize: '11px', color: '#ef4444', fontWeight: 600 }}>Incorrect Pos (Target: {itemOrder})</span>}
                                          </div>
                                       );
                                    })}
                                 </div>
                              );
                           })() : <p className="sub-text">No answer provided</p>}
                        </div>
                     ) : (
                        <div className="mcq-preview">
                           <div className="selected-ans">
                              Candidate Selected: <strong>{ans.selected_option_text || 'No Answer'}</strong>
                              {ans.selected_option_text && ans.selected_option_text === ans.correct_option_text ?
                                 <span className="correct-tag" style={{ marginLeft: '10px', color: '#16a34a', fontWeight: '800' }}>✓ CORRECT (Auto)</span> :
                                 <span className="incorrect-tag" style={{ marginLeft: '10px', color: '#ef4444', fontWeight: '800' }}>✗ INCORRECT (Auto)</span>
                              }
                           </div>
                           {ans.selected_option_text !== ans.correct_option_text && (
                              <div className="correct-ans" style={{ marginTop: '8px', fontSize: '13px', color: '#64748b' }}>
                                 Correct Answer: <strong style={{ color: '#16a34a' }}>{ans.correct_option_text}</strong>
                              </div>
                           )}
                        </div>
                     )}

                     {/* UNIFIED MANUAL MARKING & SCORE EDIT CONTROL */}
                     {canEdit && (
                        <div className="manual-mark-ctrl" style={{ marginTop: '25px', paddingTop: '20px', borderTop: '1px solid #f1f5f9', display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
                           <span style={{ fontWeight: '700', fontSize: '13px', color: '#64748b', textTransform: 'uppercase' }}>
                              {isAiPrompt ? 'Edit AI Score / Override:' : 'Admin Override:'}
                           </span>
                           <div className="protocol-btns" style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                              {isAiPrompt && (
                                 <div className="score-ctrl" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '14px', fontWeight: '600', color: '#475569' }}>Marks:</span>
                                    <input 
                                       type="number" 
                                       min="0" 
                                       max={ans.question_marks}
                                       step="0.5"
                                       value={currentScoreVal}
                                       onChange={(e) => {
                                          const raw = e.target.value;
                                          if (raw === '') {
                                             setScores({ ...scores, [ans.question_id]: '' });
                                             return;
                                          }
                                          let val = parseFloat(raw);
                                          if (isNaN(val)) return;
                                          if (val > ans.question_marks) val = ans.question_marks;
                                          if (val < 0) val = 0;
                                          setScores({ ...scores, [ans.question_id]: val });
                                          setManualMarks({ ...manualMarks, [ans.question_id]: ans.question_marks > 0 ? val >= (ans.question_marks * 0.5) : val > 0 });
                                       }}
                                       onBlur={() => {
                                          if (scores[ans.question_id] === '' || scores[ans.question_id] === undefined) {
                                             setScores({ ...scores, [ans.question_id]: 0 });
                                             setManualMarks({ ...manualMarks, [ans.question_id]: false });
                                          }
                                       }}
                                    />
                                    <span style={{ fontSize: '14px', color: '#64748b' }}>/ {ans.question_marks}</span>
                                 </div>
                              )}
                              <button
                                 type="button"
                                 onClick={() => {
                                    setManualMarks({ ...manualMarks, [ans.question_id]: true });
                                    setScores({ ...scores, [ans.question_id]: ans.question_marks });
                                 }}
                                 style={{
                                    padding: '8px 18px', borderRadius: '10px', border: 'none', fontWeight: '800', cursor: 'pointer',
                                    background: isMarkedCorrect ? '#16a34a' : '#f0fdf4',
                                    color: isMarkedCorrect ? 'white' : '#16a34a',
                                    boxShadow: isMarkedCorrect ? '0 4px 12px rgba(22,163,74,0.3)' : 'none',
                                    transition: 'all 0.2s'
                                 }}
                              >
                                 ✓ Mark Correct{isAiPrompt ? ` (${ans.question_marks})` : ''}
                              </button>
                              <button
                                 type="button"
                                 onClick={() => {
                                    setManualMarks({ ...manualMarks, [ans.question_id]: false });
                                    setScores({ ...scores, [ans.question_id]: 0 });
                                 }}
                                 style={{
                                    padding: '8px 18px', borderRadius: '10px', border: 'none', fontWeight: '800', cursor: 'pointer',
                                    background: isMarkedWrong ? '#ef4444' : '#fef2f2',
                                    color: isMarkedWrong ? 'white' : '#ef4444',
                                    boxShadow: isMarkedWrong ? '0 4px 12px rgba(239,68,68,0.3)' : 'none',
                                    transition: 'all 0.2s'
                                 }}
                              >
                                 ✗ Mark Wrong (0)
                              </button>
                           </div>
                        </div>
                     )}
                  </div>
               </div>
               );
            })}
         </div>

         <div className="ans-review-card card" style={{ marginTop: '24px' }}>
            <h4 style={{ margin: '0 0 12px 0', fontSize: '15px', color: '#1e293b' }}>Evaluator Remarks (Optional)</h4>
            {canEdit ? (
               <textarea
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder="Add optional review notes or feedback..."
                  rows={3}
                  style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0', fontFamily: 'inherit', fontSize: '14px', resize: 'vertical' }}
               />
            ) : (
               <p style={{ margin: 0, color: '#475569', fontSize: '14px' }}>{comments || 'No comments added.'}</p>
            )}
         </div>

         <style>{`
         .evaluation-module { padding: 40px; max-width: 1000px; margin: 0 auto; }
         .eval-header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 40px; gap: 16px; flex-wrap: wrap; }
         .eval-actions { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
         .locked-badge { display: flex; align-items: center; gap: 8px; background: #f1f5f9; color: var(--secondary); padding: 8px 16px; border-radius: 40px; font-weight: 600; }
         .published-badge-eval { display: inline-flex; align-items: center; gap: 8px; background: #f0fdf4; color: #16a34a; padding: 9px 16px; border-radius: 12px; font-weight: 700; font-size: 13px; border: 1px solid #bbf7d0; }
         .btn-publish-eval { display: inline-flex; align-items: center; gap: 8px; background: #007373; color: white; border: none; padding: 11px 20px; border-radius: 12px; font-weight: 700; font-size: 14px; cursor: pointer; transition: all 0.2s; box-shadow: 0 4px 12px rgba(0, 115, 115,0.2); }
         .btn-publish-eval:hover:not(:disabled) { background: #005959; transform: translateY(-1px); }
         .btn-publish-eval:disabled { opacity: 0.6; cursor: not-allowed; }
         .btn-unpublish-eval { display: inline-flex; align-items: center; gap: 6px; background: #fff7ed; color: #c2410c; border: 1px solid #fed7aa; padding: 10px 16px; border-radius: 12px; font-weight: 700; font-size: 13px; cursor: pointer; }
         .ans-review-card { padding: 30px; margin-bottom: 24px; border-radius: 16px; }
         .ans-meta { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; border-bottom: 1px solid #f1f5f9; padding-bottom: 12px; gap: 12px; flex-wrap: wrap; }
         .q-label { font-weight: 700; font-size: 13px; color: var(--secondary); text-transform: uppercase; }
         .score-ctrl input { width: 80px; text-align: center; font-weight: 700; color: var(--primary); border-radius: 8px; border: 1px solid #e2e8f0; padding: 6px; font-size: 15px; }
         .q-txt { font-weight: 600; margin-bottom: 20px; color: var(--text-main); font-size: 17px; }
         .writing-preview { background: #f8fafc; padding: 20px; border-radius: 12px; line-height: 1.6; white-space: pre-wrap; border: 1px solid var(--border); font-size: 15px; }
         .audio-preview { display: flex; flex-direction: column; gap: 12px; }
         .dl-btn { font-size: 12px; color: var(--primary); text-decoration: none; display: flex; align-items: center; gap: 4px; margin-top: 8px; }
         .auto-msg { font-size: 12px; color: #16a34a; font-weight: 500; margin-left: 10px; }
       `}</style>
      </div>
   );
   }
};

export default ResultEvaluation;
