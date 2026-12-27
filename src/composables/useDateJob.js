import { ref } from 'vue'
import api from '@/api/client'

/**
 * Queues the date job behind the Run Job buttons and polls until it finishes.
 * Results go to the page's own `message` and `error` refs.
 */
export function useDateJob({ message, error }) {
  const tempMsg = ref('')
  const didQueue = ref(false)
  const timesRun = ref(0)

  async function queueDateJob(testMode) {
    message.value = ''
    error.value = ''
    tempMsg.value = 'Queueing job...'
    didQueue.value = true
    timesRun.value = 0
    try {
      const { data } = await api.get(`/api/queue_date_job.php?test_mode=${testMode}`)
      if (data?.return_status === 'success') {
        checkJobsDone()
      } else {
        tempMsg.value = ''
        error.value = data?.error || 'Error queueing job.'
        didQueue.value = false
      }
    } catch (err) {
      tempMsg.value = ''
      error.value = err.response?.data?.message || 'Error queueing job.'
      didQueue.value = false
    }
  }

  async function checkJobsDone() {
    if (!didQueue.value) return
    try {
      const { data } = await api.get('/api/check_date_job_done.php')
      if (data?.return_status === 'done') {
        tempMsg.value = ''
        message.value = 'All jobs completed.'
        error.value = ''
        didQueue.value = false
      } else {
        setTimeout(checkJobsDone, 5000)
      }
    } catch {
      if (timesRun.value > 12) {
        error.value = 'Error checking job status. Please try again later.'
        tempMsg.value = ''
        didQueue.value = false
        return
      }
      timesRun.value += 1
      setTimeout(checkJobsDone, 5000)
    }
  }

  return { tempMsg, didQueue, queueDateJob }
}
