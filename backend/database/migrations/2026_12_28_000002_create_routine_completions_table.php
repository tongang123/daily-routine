<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('routine_completions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('routine_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('occurrence_date');
            $table->timestamp('completed_at');
            $table->timestamps();

            $table->unique(['routine_id', 'occurrence_date'], 'routine_completions_routine_date_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('routine_completions');
    }
};
