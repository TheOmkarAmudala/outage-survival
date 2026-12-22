package com.aiosnis.app

import android.app.Activity
import android.content.Intent
import android.graphics.drawable.Drawable
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ImageView
import android.widget.ListView
import android.widget.TextView

/** Tick apps on this phone: the ones that get the note, or the important ones for Focus mode. */
class PickerActivity : Activity() {

    private class Row(val pkg: String, val label: String, val icon: Drawable)

    private var all: List<Row> = emptyList()
    private var shown: List<Row> = emptyList()
    private val chosen = HashSet<String>()

    private lateinit var doneBtn: TextView
    private val importantMode by lazy { intent.getStringExtra(EXTRA_MODE) == MODE_IMPORTANT }

    private fun load(): Set<String> = if (importantMode) Prefs.important(this) else Prefs.chosen(this)
    private fun save(pkgs: Set<String>) = if (importantMode) Prefs.setImportant(this, pkgs) else Prefs.setChosen(this, pkgs)
    private lateinit var adapter: BaseAdapter

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_picker)

        chosen += load()
        if (importantMode) {
            findViewById<TextView>(R.id.pickerKicker).text = getString(R.string.picker_kicker_focus)
            findViewById<TextView>(R.id.pickerTitle).text = getString(R.string.picker_title_focus)
            findViewById<TextView>(R.id.pickerBody).text = getString(R.string.picker_body_focus)
        }
        doneBtn = findViewById(R.id.doneBtn)
        val list = findViewById<ListView>(R.id.appList)
        val loading = findViewById<View>(R.id.loading)

        adapter = object : BaseAdapter() {
            override fun getCount() = shown.size
            override fun getItem(position: Int) = shown[position]
            override fun getItemId(position: Int) = position.toLong()

            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val v = convertView ?: layoutInflater.inflate(R.layout.row_app, parent, false)
                val row = shown[position]
                v.findViewById<ImageView>(R.id.rowIcon).setImageDrawable(row.icon)
                val picked = row.pkg in chosen
                v.findViewById<TextView>(R.id.rowLabel).apply {
                    text = row.label
                    setTextColor(getColor(if (picked) R.color.lime else R.color.paper))
                }
                v.findViewById<CheckBox>(R.id.rowCheck).isChecked = picked
                return v
            }
        }
        list.adapter = adapter

        list.setOnItemClickListener { _, _, position, _ ->
            val pkg = shown[position].pkg
            if (!chosen.remove(pkg)) chosen.add(pkg)
            save(chosen)
            adapter.notifyDataSetChanged()
            updateDone()
        }

        findViewById<EditText>(R.id.search).addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) = filter(s?.toString().orEmpty())
        })

        doneBtn.setOnClickListener { finish() }
        updateDone()

        // Reading every app's name and icon takes a moment, so do it off the main thread.
        Thread {
            val rows = loadApps()
            runOnUiThread {
                all = rows
                filter(findViewById<EditText>(R.id.search).text.toString())
                loading.visibility = View.GONE
            }
        }.start()
    }

    private fun loadApps(): List<Row> {
        val pm = packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(launcher, 0)
            .map { it.activityInfo.packageName }
            .distinct()
            .filter { it != packageName }
            .mapNotNull { pkg ->
                runCatching {
                    val info = pm.getApplicationInfo(pkg, 0)
                    Row(pkg, pm.getApplicationLabel(info).toString(), pm.getApplicationIcon(info))
                }.getOrNull()
            }
            .sortedBy { it.label.lowercase() }
    }

    private fun filter(query: String) {
        val q = query.trim().lowercase()
        shown = if (q.isEmpty()) all else all.filter { it.label.lowercase().contains(q) }
        adapter.notifyDataSetChanged()
    }

    private fun updateDone() {
        doneBtn.text = if (chosen.isEmpty()) {
            getString(R.string.picker_done)
        } else {
            getString(R.string.picker_done_n, chosen.size)
        }
    }

    companion object {
        const val EXTRA_MODE = "mode"
        const val MODE_IMPORTANT = "important"
    }
}
