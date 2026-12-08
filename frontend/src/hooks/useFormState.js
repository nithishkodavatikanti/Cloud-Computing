import { useState } from 'react'

// Keeps the values and error messages of a form.
//   initialValues: { fieldName: startValue, ... }
//   validate:      a function (values) => { fieldName: 'message' } (empty object = valid)
//   fieldOrder:    field ids in the order they appear (the first invalid one gets the focus)
export function useFormState(initialValues, validate, fieldOrder) {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})

  // Updates a field. Fields that already show an error are re-checked while the person types.
  const setValue = (name, value) => {
    const next = { ...values, [name]: value }
    setValues(next)
    if (Object.keys(errors).length > 0) {
      const fresh = validate(next)
      setErrors(Object.fromEntries(Object.keys(errors).filter((key) => fresh[key]).map((key) => [key, fresh[key]])))
    }
  }

  // Checks one field when the person leaves it
  const handleBlur = (name) => {
    const fresh = validate(values)
    setErrors((previous) => {
      const next = { ...previous }
      if (fresh[name]) next[name] = fresh[name]
      else delete next[name]
      return next
    })
  }

  // Checks everything. Returns true when valid. Otherwise it shows the errors and focuses the first invalid field.
  const validateAll = () => {
    const found = validate(values)
    setErrors(found)
    const first = fieldOrder.find((name) => found[name])
    if (first) {
      document.getElementById(first)?.focus()
      return false
    }
    return true
  }

  return { values, errors, setValue, handleBlur, validateAll }
}